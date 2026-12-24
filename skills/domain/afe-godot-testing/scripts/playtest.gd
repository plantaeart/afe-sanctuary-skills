#!/usr/bin/env -S godot --headless --script
extends SceneTree
## A scripted session of a game, run headless: loads the main scene (or `scene`), sends input events, waits, and checks
## the state of nodes. Usage (through play.sh): godot --headless --path <game> -s playtest.gd -- <script.json> [--out dir]
## Script: {"scene": "res://scenes/main.tscn", "steps": [ ... ]}. Steps:
##   {"wait": 0.5}                         seconds of game time
##   {"frames": 3}                         process frames
##   {"press": "jump"} / {"release": "jump"} / {"hold": "right", "for": 0.3}   input actions
##   {"key": "SPACE"}                      a key press and release
##   {"mouse": [100, 0]}                   the mouse moves by that much, in window pixels as a real one: the game gets it
##                                         divided by its stretch (a 640 wide view in a 1920 window: 150 arrives as 50)
##   {"click": "left", "at": [960, 540]}   press and release of left, right or middle; `at` in window pixels (default:
##                                         where the mouse is, first the middle of the window)
##   {"expect": "Player:position:x", "gt": 10}   node path, then the property path; eq ne gt ge lt le
##   {"print": "Player:position"}          shows a value
##   {"screenshot": "name", "to": "level-1"}   writes <out>/name.png when a window exists (skipped headless); with `to`,
##                                         test-results/level-1/name.png (letters, digits, - and _)
##   {"overview": "name"}                  the same for the whole scene from above, no HUD; the last step: it stops the game
## Node paths start below the scene's root. Every check prints PASS or FAIL; the process exits 1 on a FAIL. A step that is
## not one of these fails the session before it starts.

const OPS: Array[String] = ["eq", "ne", "gt", "ge", "lt", "le"]
## Each step, and the words that can stand next to it.
const STEPS := {
	"wait": [],
	"frames": [],
	"press": [],
	"release": [],
	"hold": ["for"],
	"key": [],
	"mouse": [],
	"click": ["at"],
	"expect": OPS,
	"print": [],
	"screenshot": ["to"],
	"overview": ["to"],
}
const BUTTONS := {
	"left": MOUSE_BUTTON_LEFT, "right": MOUSE_BUTTON_RIGHT, "middle": MOUSE_BUTTON_MIDDLE
}

var _checks := 0
var _failures := 0
var _out := "res://test-results/playtest"
var _scene: Node
var _mouse := Vector2.ZERO


func _initialize() -> void:
	_run.call_deferred()


func _run() -> void:
	var args := OS.get_cmdline_user_args()
	if args.is_empty():
		_fail("usage: -- <script.json> [--out dir]")
		quit(1)
		return
	if args.size() >= 3 and args[1] == "--out":
		_out = args[2]
	var parsed: Variant = JSON.parse_string(FileAccess.get_file_as_string(args[0]))
	if typeof(parsed) != TYPE_DICTIONARY or typeof(parsed.get("steps")) != TYPE_ARRAY:
		_fail('%s is not a playtest script (an object with "steps")' % args[0])
		quit(1)
		return
	var steps: Array = parsed["steps"]
	for i in steps.size():
		var problem := _problem(steps[i], i == steps.size() - 1)
		if problem != "":
			_fail("step %d %s: %s" % [i + 1, JSON.stringify(steps[i]), problem])
	if _failures > 0:
		quit(1)
		return
	var scene_path: String = parsed.get(
		"scene", ProjectSettings.get_setting("application/run/main_scene", "")
	)
	var packed := load(scene_path) as PackedScene
	if packed == null:
		_fail("cannot load the scene %s" % scene_path)
		quit(1)
		return
	if DisplayServer.get_name() == "headless":
		root.size = _window_size()
	_mouse = Vector2(root.size) / 2
	_scene = packed.instantiate()
	root.add_child(_scene)
	current_scene = _scene
	await process_frame
	for step in steps:
		await _step(step)
	print("PLAYTEST %d checks, %d failed" % [_checks, _failures])
	quit(1 if _failures > 0 else 0)


## The size the game's window opens with. Headless there is a tiny one: the mouse steps would be scaled by it.
func _window_size() -> Vector2i:
	var at := "display/window/size/"
	var size := Vector2i(
		ProjectSettings.get_setting(at + "window_width_override", 0),
		ProjectSettings.get_setting(at + "window_height_override", 0)
	)
	if size.x == 0 or size.y == 0:
		size = Vector2i(
			ProjectSettings.get_setting(at + "viewport_width"),
			ProjectSettings.get_setting(at + "viewport_height")
		)
	return size


## What is wrong with a step, "" when nothing is.
func _problem(step: Variant, last: bool) -> String:
	var kinds: Array = []
	if typeof(step) == TYPE_DICTIONARY:
		kinds = STEPS.keys().filter(func(k: String) -> bool: return step.has(k))
	if kinds.size() != 1:
		return "a step is an object with one of %s" % ", ".join(STEPS.keys())
	var kind: String = kinds[0]
	for word: String in step:
		if word != kind and not word in STEPS[kind]:
			return 'unknown word "%s"' % word
	var value: Variant = step[kind]
	match kind:
		"wait", "frames":
			return "" if _is_number(value) and value >= 0 else "needs a number"
		"mouse":
			return "" if _is_pair(value) else "needs [dx, dy]"
		"click":
			if not BUTTONS.has(value):
				return "the button is left, right or middle"
			return "" if _is_pair(step.get("at", [0, 0])) else "at needs [x, y]"
	if typeof(value) != TYPE_STRING or value == "":
		return "needs a name"
	if kind == "hold" and not _is_number(step.get("for", 0.1)):
		return "for needs a number of seconds"
	if kind == "key" and OS.find_keycode_from_string(value) == KEY_NONE:
		return "unknown key"
	if kind == "expect" and step.size() == 1:
		return "needs one of %s" % ", ".join(OPS)
	if kind in ["screenshot", "overview"]:
		if value.contains("/") or value.contains("\\"):
			return 'a picture has a plain name; its folder is "to"'
		if step.has("to") and not _is_subject(step["to"]):
			return "to needs a plain name such as level-1 (letters, digits, - and _)"
	if kind == "overview" and not last:
		return "it is the last step"
	return ""


func _is_number(value: Variant) -> bool:
	return typeof(value) in [TYPE_INT, TYPE_FLOAT]


func _is_subject(value: Variant) -> bool:
	var plain := RegEx.create_from_string("^[A-Za-z0-9][A-Za-z0-9_-]*\\z")
	return typeof(value) == TYPE_STRING and plain.search(value) != null


func _is_pair(value: Variant) -> bool:
	return typeof(value) == TYPE_ARRAY and value.size() == 2 and value.all(_is_number)


func _step(step: Dictionary) -> void:
	for kind in ["press", "release", "hold"]:
		if step.has(kind) and not InputMap.has_action(step[kind]):
			_fail("the game has no input action %s" % step[kind])
			return
	if step.has("wait"):
		await create_timer(float(step["wait"])).timeout
	elif step.has("frames"):
		for i in int(step["frames"]):
			await process_frame
	elif step.has("press"):
		Input.action_press(step["press"])
	elif step.has("release"):
		Input.action_release(step["release"])
	elif step.has("hold"):
		Input.action_press(step["hold"])
		await create_timer(float(step.get("for", 0.1))).timeout
		Input.action_release(step["hold"])
	elif step.has("key"):
		_key(String(step["key"]))
		await process_frame
	elif step.has("mouse"):
		var motion := InputEventMouseMotion.new()
		motion.relative = Vector2(step["mouse"][0], step["mouse"][1])
		motion.screen_relative = motion.relative
		_mouse += motion.relative
		_send(motion)
		await process_frame
	elif step.has("click"):
		if step.has("at"):
			_mouse = Vector2(step["at"][0], step["at"][1])
		for pressed in [true, false]:
			var click := InputEventMouseButton.new()
			click.button_index = BUTTONS[step["click"]]
			click.pressed = pressed
			_send(click)
			await process_frame
	elif step.has("expect"):
		_expect(step)
	elif step.has("print"):
		print("VALUE %s = %s" % [step["print"], _value(step["print"])])
	elif step.has("screenshot"):
		await _screenshot(String(step["screenshot"]), root, _folder(step))
	elif step.has("overview"):
		await _overview(String(step["overview"]), _folder(step))


func _folder(step: Dictionary) -> String:
	return "res://test-results/%s" % step["to"] if step.has("to") else _out


func _send(event: InputEventMouse) -> void:
	event.position = _mouse
	event.global_position = _mouse
	Input.parse_input_event(event)


func _key(name: String) -> void:
	var code := OS.find_keycode_from_string(name)
	for pressed in [true, false]:
		var event := InputEventKey.new()
		event.keycode = code
		event.physical_keycode = code
		event.pressed = pressed
		Input.parse_input_event(event)


func _value(path: String) -> Variant:
	var parts := path.split(":", true, 1)
	var node := _scene if parts[0] == "" else _scene.get_node_or_null(NodePath(parts[0]))
	if node == null:
		return null
	return node.get_indexed(NodePath(parts[1])) if parts.size() > 1 else node


func _expect(step: Dictionary) -> void:
	var path: String = step["expect"]
	var actual: Variant = _value(path)
	var ok := true
	var wanted: Array[String] = []
	for op in OPS:
		if step.has(op):
			wanted.append("%s %s" % [op, step[op]])
			ok = ok and _compare(op, actual, step[op])
	_checks += 1
	if ok:
		print("PASS %s (%s)" % [path, actual])
	else:
		_fail("%s: got %s, wanted %s" % [path, actual, " and ".join(wanted)])


func _compare(op: String, actual: Variant, wanted: Variant) -> bool:
	if actual == null:
		return false
	match op:
		"eq":
			return actual == wanted
		"ne":
			return actual != wanted
		"gt":
			return actual > wanted
		"ge":
			return actual >= wanted
		"lt":
			return actual < wanted
		"le":
			return actual <= wanted
	return false


## A picture of the whole scene, fitted to the frame, without the HUD. It moves the view, so it stops the game (a camera
## script would take the view back) and nothing is put back.
func _overview(name: String, folder: String) -> void:
	paused = true
	var nodes := _below(root)
	var view := _frame_3d(nodes)
	if view == null and _frame_2d(nodes):
		view = root
	if view == null:
		print("NOTE no overview: the scene draws nothing to frame")
		return
	await process_frame
	await _screenshot(name, view, folder)


## Internal children too: an old TileMap keeps its layers there.
func _below(node: Node) -> Array[Node]:
	var found: Array[Node] = [node]
	for child in node.get_children(true):
		found.append_array(_below(child))
	return found


## Puts a camera above everything 3D that is visible, looking down at it from an angle. Returns the viewport it is in
## (a pixel-art game can draw its 3D world in a small one), null when there is nothing 3D.
## shortcut: a sky dome made of a mesh counts as scenery and makes the rest small, leave such meshes out when a game has one.
func _frame_3d(nodes: Array[Node]) -> Viewport:
	var view: Viewport = null
	var box := AABB()
	for node in nodes:
		if not (node is GeometryInstance3D or node is GridMap) or not node.is_visible_in_tree():
			continue
		if view != null and node.get_viewport() != view:
			continue
		var parts: Array[AABB] = []
		if node is GridMap:
			var meshes: Array = node.get_meshes()
			for i in range(0, meshes.size(), 2):
				parts.append(meshes[i] * meshes[i + 1].get_aabb())
		else:
			parts.append(node.get_aabb())
		for part in parts:
			if part.size == Vector3.ZERO:
				continue
			part = node.global_transform * part
			box = part if view == null else box.merge(part)
			view = node.get_viewport()
	if view == null:
		return null
	view.canvas_cull_mask = 0
	var camera := Camera3D.new()
	var played := view.get_camera_3d()
	if played != null:
		camera.environment = played.environment
		camera.attributes = played.attributes
	view.add_child(camera)
	camera.fov = 50.0
	# From the front of its long side, which fills a wide frame best.
	var from := Vector3(0.4, 0.9, 1.0) if box.size.x >= box.size.z else Vector3(1.0, 0.9, 0.4)
	camera.look_at_from_position(box.get_center() + from, box.get_center())
	# The closest place from which every corner is in the frame. A corner at (x, y, z) of the camera's axes is when
	# |x - camera.x| <= (camera.z - z) * tan(half the angle of view), and the same for y.
	var size := view.get_visible_rect().size
	var slope := Vector2(size.x / size.y, 1.0) * tan(deg_to_rad(camera.fov / 2.0)) * 0.95
	var low := Vector2.INF
	var high := -Vector2.INF
	for i in 8:
		var corner := (box.get_endpoint(i) - box.get_center()) * camera.global_basis
		var side := Vector2(corner.x, corner.y)
		low = low.min(side - corner.z * slope)
		high = high.max(side + corner.z * slope)
	var needed := (high - low) / (2.0 * slope)
	var distance := maxf(needed.x, needed.y)
	var middle := (low + high) / 2.0
	camera.global_position = (
		box.get_center() + camera.global_basis * Vector3(middle.x, middle.y, distance)
	)
	camera.near = maxf(distance / 1000.0, 0.01)
	camera.far = distance + box.size.length()
	camera.make_current()
	return view


## Moves and zooms the canvas so everything 2D that is visible is in the frame; false when there is nothing.
## shortcut: a 2D world drawn in a SubViewport is framed as its container shows it, look inside it when a game needs that.
func _frame_2d(nodes: Array[Node]) -> bool:
	var box := Rect2()
	for node in nodes:
		# Layers above the world are the HUD; those below it are backgrounds.
		if node is CanvasLayer and node.layer > 0 and not node.follow_viewport_enabled:
			node.visible = false
	for node in nodes:
		if not node is CanvasItem or not node.is_visible_in_tree():
			continue
		if node.get_viewport() != root or node.get_canvas_layer_node() != null:
			continue
		var part := RenderingServer.debug_canvas_item_get_rect(node.get_canvas_item())
		if node is TileMapLayer and node.tile_set != null:
			var cells: Rect2i = node.get_used_rect()
			var tile := Vector2(node.tile_set.tile_size)
			for cell in [
				cells.position,
				cells.end - Vector2i.ONE,
				Vector2i(cells.position.x, cells.end.y - 1),
				Vector2i(cells.end.x - 1, cells.position.y)
			]:
				if cells.has_area():
					var drawn := Rect2(node.map_to_local(cell) - tile / 2.0, tile)
					part = part.merge(drawn) if part.has_area() else drawn
		if part.has_area():
			part = node.get_global_transform() * part
			box = box.merge(part) if box.has_area() else part
	if not box.has_area():
		return false
	var size := root.get_visible_rect().size
	var zoom := minf(size.x / box.size.x, size.y / box.size.y) * 0.95
	root.canvas_transform = Transform2D(
		0.0, Vector2(zoom, zoom), 0.0, size / 2.0 - box.get_center() * zoom
	)
	return true


func _screenshot(name: String, view: Viewport, folder: String) -> void:
	if DisplayServer.get_name() == "headless":
		print("SKIP screenshot %s (no window: run with --window)" % name)
		return
	await RenderingServer.frame_post_draw
	DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(folder))
	var file := ProjectSettings.globalize_path("%s/%s.png" % [folder, name])
	var error := view.get_texture().get_image().save_png(file)
	if error != OK:
		_fail("screenshot %s: %s" % [file, error_string(error)])
		return
	print("SHOT %s" % file)


func _fail(message: String) -> void:
	_failures += 1
	print("FAIL %s" % message)
