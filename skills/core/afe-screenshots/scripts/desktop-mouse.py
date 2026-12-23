#!/usr/bin/env python3
"""A mouse for the invisible screen of desktop.sh.

It stays plugged in: a tool that adds a mouse for one click and removes it again loses the click, because the app has not
seen the mouse yet. Speaks Wayland through the system's libwayland-client, to the compositor in WAYLAND_DISPLAY only.

  desktop-mouse.py <width> <height>     then one command per line on standard input, answered with "ok":
  move <x> <y> | click <x> <y> [left|right|middle] | drag <x> <y> <to-x> <to-y> | scroll <x> <y> <steps, negative is up>
"""
import ctypes
import ctypes.util
import os
import sys
import time
from ctypes import POINTER, Structure, Union, c_char_p, c_int, c_int32, c_uint32, c_void_p, cast, pointer

BUTTONS = {"left": 272, "right": 273, "middle": 274}


class Message(Structure):
    _fields_ = [("name", c_char_p), ("signature", c_char_p), ("types", POINTER(c_void_p))]


class Interface(Structure):
    _fields_ = [
        ("name", c_char_p),
        ("version", c_int),
        ("method_count", c_int),
        ("methods", POINTER(Message)),
        ("event_count", c_int),
        ("events", c_void_p),
    ]


class Argument(Union):
    _fields_ = [("i", c_int32), ("u", c_uint32), ("f", c_int32), ("s", c_char_p), ("o", c_void_p)]


def interface(name, version, requests):
    messages = (Message * len(requests))()
    for index, (request, signature, types) in enumerate(requests):
        messages[index] = Message(request, signature, (c_void_p * max(len(types), 1))(*types))
    return Interface(name, version, len(requests), messages, 0, None)


NONE = [None] * 5
POINTER_V1 = interface(
    b"zwlr_virtual_pointer_v1",
    1,
    [
        (b"motion", b"uff", NONE),
        (b"motion_absolute", b"uuuuu", NONE),
        (b"button", b"uuu", NONE),
        (b"axis", b"uuf", NONE),
        (b"frame", b"", []),
        (b"axis_source", b"u", NONE),
        (b"axis_stop", b"uu", NONE),
        (b"axis_discrete", b"uufi", NONE),
        (b"destroy", b"", []),
    ],
)
MANAGER_V1 = interface(
    b"zwlr_virtual_pointer_manager_v1",
    1,
    [(b"create_virtual_pointer", b"?on", [None, ctypes.addressof(POINTER_V1)]), (b"destroy", b"", [])],
)
MOTION_ABSOLUTE, BUTTON, FRAME, AXIS_SOURCE, AXIS_DISCRETE = 1, 2, 4, 5, 7


class Mouse:
    def __init__(self, width, height):
        name = os.environ.get("SHOTS_LIBWAYLAND") or ctypes.util.find_library("wayland-client") or "libwayland-client.so.0"
        self.lib = lib = ctypes.CDLL(name)
        self.size = (width, height)
        lib.wl_display_connect.restype = c_void_p
        lib.wl_display_connect.argtypes = [c_char_p]
        lib.wl_display_roundtrip.argtypes = [c_void_p]
        lib.wl_proxy_marshal_array_flags.restype = c_void_p
        lib.wl_proxy_marshal_array_flags.argtypes = [c_void_p, c_uint32, c_void_p, c_uint32, c_uint32, POINTER(Argument)]
        lib.wl_proxy_add_listener.argtypes = [c_void_p, c_void_p, c_void_p]
        self.display = lib.wl_display_connect(None)
        if not self.display:
            sys.exit("no compositor in WAYLAND_DISPLAY")
        registry_type = Interface.in_dll(lib, "wl_registry_interface")
        registry = self.send(self.display, 1, [Argument()], registry_type)
        known = {}
        on_global = ctypes.CFUNCTYPE(None, c_void_p, c_void_p, c_uint32, c_char_p, c_uint32)
        on_remove = ctypes.CFUNCTYPE(None, c_void_p, c_void_p, c_uint32)
        self.callbacks = (
            on_global(lambda _data, _registry, number, kind, _version: known.__setitem__(kind, number)),
            on_remove(lambda *_: None),
        )
        self.listener = (c_void_p * 2)(*(cast(callback, c_void_p) for callback in self.callbacks))
        lib.wl_proxy_add_listener(registry, self.listener, None)
        lib.wl_display_roundtrip(self.display)
        if MANAGER_V1.name not in known:
            sys.exit("the compositor has no virtual mouse (sway has)")
        bind = [Argument(u=known[MANAGER_V1.name]), Argument(s=MANAGER_V1.name), Argument(u=1), Argument()]
        manager = self.send(registry, 0, bind, MANAGER_V1)
        self.mouse = self.send(manager, 0, [Argument(), Argument()], POINTER_V1)
        lib.wl_display_roundtrip(self.display)

    def send(self, target, request, arguments, makes=None):
        array = (Argument * max(len(arguments), 1))(*arguments)
        made = cast(pointer(makes), c_void_p) if makes is not None else None
        return self.lib.wl_proxy_marshal_array_flags(target, request, made, 1, 0, array)

    def tell(self, request, *numbers):
        self.send(self.mouse, request, [Argument(u=number & 0xFFFFFFFF) for number in numbers])

    def commit(self, pause):
        self.tell(FRAME)
        if self.lib.wl_display_roundtrip(self.display) < 0:
            sys.exit("the compositor is gone")
        time.sleep(pause)

    def move(self, x, y, pause=0.03):
        self.tell(MOTION_ABSOLUTE, now(), x, y, *self.size)
        self.commit(pause)

    def go(self, x, y):
        self.move(max(x - 3, 0), y)  # an app may ignore a mouse that was always there
        self.move(x, y, 0.15)

    def button(self, name, down):
        self.tell(BUTTON, now(), BUTTONS[name], int(down))
        self.commit(0.08)

    def run(self, command, *rest):
        if command == "move":
            self.go(int(rest[0]), int(rest[1]))
        elif command == "click":
            self.go(int(rest[0]), int(rest[1]))
            name = rest[2] if len(rest) > 2 else "left"
            self.button(name, True)
            self.button(name, False)
        elif command == "drag":
            x, y, to_x, to_y = map(int, rest)
            self.go(x, y)
            self.button("left", True)
            for step in range(1, 11):
                self.move(x + (to_x - x) * step // 10, y + (to_y - y) * step // 10)
            self.button("left", False)
        elif command == "scroll":
            x, y, steps = map(int, rest)
            self.go(x, y)
            for _ in range(abs(steps)):
                self.tell(AXIS_SOURCE, 0)
                step = 1 if steps > 0 else -1
                self.tell(AXIS_DISCRETE, now(), 0, step * 15 * 256, step)  # apps ignore a wheel without its steps
                self.commit(0.03)
        else:
            raise ValueError(f"unknown command: {command}")


def now():
    return int(time.monotonic() * 1000)


def main():
    mouse = Mouse(int(sys.argv[1]), int(sys.argv[2]))
    print("ok", flush=True)
    for line in sys.stdin:
        try:
            mouse.run(*line.split())
            print("ok", flush=True)
        except (ValueError, TypeError, IndexError, KeyError) as error:
            print(f"cannot do '{line.strip()}': {error}", flush=True)


if __name__ == "__main__":
    main()
