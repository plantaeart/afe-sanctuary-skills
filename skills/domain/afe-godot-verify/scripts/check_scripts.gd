#!/usr/bin/env -S godot --headless --script
extends SceneTree
## Loads and reloads every GDScript of the project outside addons/, so the engine reports
## every parse and type error. Run by the verify gate:
##   godot --headless --path <game> --script <this file>
## Exit 1 when a script fails to load. Godot exits 0 on a script error: the exit code here
## is the script's own verdict, not the engine's.


func _init() -> void:
	var failed: Array[String] = []
	for path in _walk("res://"):
		if not path.ends_with(".gd") or path.begins_with("res://addons/"):
			continue
		var script = ResourceLoader.load(path, "", ResourceLoader.CACHE_MODE_IGNORE)
		var err: int = script.reload() if script != null else FAILED
		if err != OK:
			failed.append(path)
	print("CHECK ", "FAIL " if failed else "PASS", failed)
	quit(1 if failed else 0)


## Every file under `dir`, skipping hidden folders and the ones Godot ignores (`.gdignore`).
func _walk(dir: String) -> PackedStringArray:
	var out: PackedStringArray = []
	var d := DirAccess.open(dir)
	if d == null:
		return out
	d.list_dir_begin()
	var name := d.get_next()
	while name != "":
		var path := dir.path_join(name)
		if d.current_is_dir():
			var hidden := name.begins_with(".")
			var ignored := hidden or FileAccess.file_exists(path.path_join(".gdignore"))
			if not ignored:
				out.append_array(_walk(path))
		else:
			out.append(path)
		name = d.get_next()
	return out
