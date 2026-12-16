#!/usr/bin/env -S godot --headless --script
extends SceneTree
## Builds a SpriteFrames resource from a sprite sheet (one row, frames left to right)
## and saves it. Usage, from the game's folder (the sheet must be imported first: the
## gate's import step does it):
##   godot --headless --path <game> --script <this file> -- --sheet res://assets/knight.png \
##     --frames 8 --out res://assets/knight.tres [--fps 12] [--no-loop] [--name default]
## Exit 1 on a refusal. Godot exits 0 on a script error: the exit code here is the script's own.

const USAGE := (
	"usage: --sheet <imported png> --frames <count> --out <.tres> "
	+ "[--fps 12] [--no-loop] [--name default]"
)


func _init() -> void:
	var problem := _run(_options())
	if problem.is_empty():
		quit()
	else:
		printerr("FAIL: " + problem)
		quit(1)


## "" when the resource was written, else the problem.
func _run(options: Dictionary) -> String:
	var sheet: String = options.get("sheet", "")
	var out: String = options.get("out", "")
	var frames := int(options.get("frames", "0"))
	if sheet.is_empty() or out.is_empty() or frames < 1:
		return USAGE
	var texture: Texture2D = load(sheet)
	if texture == null:
		return "%s is not an imported texture: run godot --headless --import first" % sheet
	var width := texture.get_width()
	if width % frames != 0:
		return "%s is %d px wide: not a multiple of %d frames" % [sheet, width, frames]
	var fps := float(options.get("fps", "12"))
	var loop := not options.has("no-loop")
	var anim: String = options.get("name", "default")
	var err := ResourceSaver.save(build(texture, frames, fps, loop, anim), out)
	if err != OK:
		return "could not write %s (error %d)" % [out, err]
	@warning_ignore("integer_division")
	var frame_width := texture.get_width() / frames
	var size := "%dx%d" % [frame_width, texture.get_height()]
	var motion := "%s fps, %s" % [options.get("fps", "12"), "looping" if loop else "once"]
	print("WROTE %s: %d frames of %s, %s" % [out, frames, size, motion])
	return ""


## The SpriteFrames of a single-row sheet: one AtlasTexture per frame, left to right.
static func build(
	texture: Texture2D, count: int, fps: float, loop: bool, anim: String
) -> SpriteFrames:
	var frames := SpriteFrames.new()
	if not frames.has_animation(anim):
		frames.add_animation(anim)
	frames.set_animation_loop(anim, loop)
	frames.set_animation_speed(anim, fps)
	@warning_ignore("integer_division")
	var frame_width := texture.get_width() / count
	for i in count:
		var atlas := AtlasTexture.new()
		atlas.atlas = texture
		atlas.region = Rect2(i * frame_width, 0, frame_width, texture.get_height())
		frames.add_frame(anim, atlas)
	if anim != "default" and frames.has_animation("default"):
		frames.remove_animation("default")
	return frames


## The arguments after `--`: `--key value` pairs; a `--key` without a value is "1".
func _options() -> Dictionary:
	var options := {}
	var args := OS.get_cmdline_user_args()
	var i := 0
	while i < args.size():
		if args[i].begins_with("--"):
			var key := args[i].trim_prefix("--")
			if i + 1 < args.size() and not args[i + 1].begins_with("--"):
				options[key] = args[i + 1]
				i += 1
			else:
				options[key] = "1"
		i += 1
	return options
