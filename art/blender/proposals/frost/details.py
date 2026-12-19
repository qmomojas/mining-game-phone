"""Re-render two close views of the working parts without changing the saved camera."""
from pathlib import Path
import bpy

folder = Path(__file__).resolve().parent
bpy.ops.wm.open_mainfile(filepath=str(folder / "scene.blend"))
scene = bpy.context.scene
output = Path(bpy.path.abspath(scene.render.filepath)).parent
camera = scene.camera.data
lens = camera.lens
scene.render.resolution_x = 960
scene.render.resolution_y = 576
camera.sensor_fit = "HORIZONTAL"

# Position and field width as fractions of the original frame width.
for name, x, z, span in [
    ("head", 0.215, 0.073, 0.422),
    ("glove", 0.361, -0.178, 0.256),
]:
    camera.lens = lens / span
    camera.shift_x = x / span
    camera.shift_y = z / span
    scene.render.filepath = str(output / (name + ".png"))
    bpy.ops.render.render(write_still=True)
