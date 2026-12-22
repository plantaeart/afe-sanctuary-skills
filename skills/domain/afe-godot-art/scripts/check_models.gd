#!/usr/bin/env -S godot --headless --script
extends SceneTree
# Loads every assets/models/*.glb of the game and fails when one does not import or has no MeshInstance3D.
# Usage: godot --headless --path <game> --script check_models.gd   (the game is imported first)


func _init() -> void:
	var bad := 0
	var dir := DirAccess.open("res://assets/models")
	var files: Array = []
	if dir != null:
		for file in dir.get_files():
			if file.ends_with(".glb"):
				files.append(file)
	files.sort()
	for file in files:
		var scene := load("res://assets/models/%s" % file) as PackedScene
		var root: Node = scene.instantiate() if scene != null else null
		if root == null:
			push_error("art: %s does not import as a scene (run godot --headless --path <game> --import)" % file)
			bad += 1
			continue
		if root.find_children("*", "MeshInstance3D", true, false).is_empty() and not root is MeshInstance3D:
			push_error("art: %s has no MeshInstance3D" % file)
			bad += 1
		root.free()
	print("art: %d models, %d bad" % [files.size(), bad])
	quit(1 if bad > 0 else 0)
