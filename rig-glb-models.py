import bpy
import math
import os
import sys
from mathutils import Matrix, Vector


ROOT = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(ROOT, "arena-assets")


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for datablocks in (bpy.data.objects, bpy.data.armatures, bpy.data.meshes, bpy.data.materials):
        for block in list(datablocks):
            if block.users == 0:
                datablocks.remove(block)


def imported_mesh(path):
    bpy.ops.import_scene.gltf(filepath=path)
    meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    if not meshes:
        raise RuntimeError(f"No mesh in {path}")
    source = max(meshes, key=lambda obj: len(obj.data.vertices))
    depsgraph = bpy.context.evaluated_depsgraph_get()
    evaluated = source.evaluated_get(depsgraph)
    data = bpy.data.meshes.new_from_object(evaluated, preserve_all_data_layers=True, depsgraph=depsgraph)
    data.transform(evaluated.matrix_world)
    mesh = bpy.data.objects.new("Fighter", data)
    bpy.context.collection.objects.link(mesh)
    for obj in list(bpy.context.scene.objects):
        if obj != mesh:
            bpy.data.objects.remove(obj, do_unlink=True)
    return mesh


def normalize_mesh(mesh):
    coords = [v.co.copy() for v in mesh.data.vertices]
    low = Vector((min(v.x for v in coords), min(v.y for v in coords), min(v.z for v in coords)))
    high = Vector((max(v.x for v in coords), max(v.y for v in coords), max(v.z for v in coords)))
    height = max(high.z - low.z, 1e-5)
    factor = 1.0 / height
    center_x = (low.x + high.x) * .5
    center_y = (low.y + high.y) * .5
    transform = Matrix.Scale(factor, 4) @ Matrix.Translation(Vector((-center_x, -center_y, -low.z)))
    mesh.data.transform(transform)
    mesh.data.update()


def add_bone(edit_bones, name, head, tail, parent=None):
    bone = edit_bones.new(name)
    bone.head = head
    bone.tail = tail
    if parent:
        bone.parent = edit_bones[parent]
        bone.use_connect = False
    return bone


def make_armature(label):
    data = bpy.data.armatures.new(f"{label}_NEW_RIG")
    armature = bpy.data.objects.new(f"{label}_NEW_RIG", data)
    bpy.context.collection.objects.link(armature)
    bpy.context.view_layer.objects.active = armature
    armature.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bones = {
        "root": ((0, 0, 0), (0, 0, .09), None),
        "pelvis": ((0, 0, .17), (0, 0, .25), "root"),
        "spine": ((0, 0, .25), (0, 0, .33), "pelvis"),
        "chest": ((0, 0, .33), (0, 0, .42), "spine"),
        "neck": ((0, 0, .41), (0, 0, .50), "chest"),
        "head": ((0, 0, .45), (0, 0, .95), "neck"),
    }
    shoulder, elbow, hand, hip = (.15, .25, .36, .115) if label == "LILO" else (.16, .24, .33, .13)
    for side, sign in (("L", 1), ("R", -1)):
        def limb(name, head, tail, parent):
            bones[f"{name}.{side}"] = ((head[0] * sign, *head[1:]), (tail[0] * sign, *tail[1:]), parent)

        limb("clavicle", (.04, 0, .36), (shoulder, 0, .36), "chest")
        limb("upper_arm", (shoulder, 0, .36), (elbow, 0, .33), f"clavicle.{side}")
        limb("forearm", (elbow, 0, .33), (hand - .045, 0, .315), f"upper_arm.{side}")
        limb("hand", (hand - .045, 0, .315), (hand, -.02, .31), f"forearm.{side}")
        limb("thigh", (hip, 0, .18), (hip, 0, .12), "pelvis")
        limb("calf", (hip, 0, .12), (hip, 0, .06), f"thigh.{side}")
        limb("foot", (hip, 0, .06), (hip, -.10, .035), f"calf.{side}")
    for name, (head, tail, parent) in bones.items():
        add_bone(data.edit_bones, name, head, tail, parent)
    bpy.ops.object.mode_set(mode="OBJECT")
    armature.display_type = "WIRE"
    armature.hide_render = True
    return armature, bones


def segment_distance(point, head, tail):
    direction = tail - head
    length_sq = direction.length_squared
    if length_sq == 0:
        return (point - head).length
    t = max(0.0, min(1.0, (point - head).dot(direction) / length_sq))
    return (point - (head + direction * t)).length


def bind(mesh, armature, bones):
    names = list(bones)
    groups = {name: mesh.vertex_groups.new(name=name) for name in names}
    segments = [(name, Vector(head), Vector(tail)) for name, (head, tail, _) in bones.items()]
    for vertex in mesh.data.vertices:
        point = vertex.co
        if point.z >= .49:
            groups["head"].add([vertex.index], 1, "REPLACE")
            continue
        scored = []
        for name, head, tail in segments:
            distance = segment_distance(point, head, tail)
            if name == "root":
                continue
            score = math.exp(-((distance / .09) ** 2))
            scored.append((score, name))
        scored.sort(reverse=True)
        selected = scored[:4]
        total = sum(score for score, _ in selected) or 1.0
        for score, name in selected:
            groups[name].add([vertex.index], score / total, "REPLACE")
    modifier = mesh.modifiers.new("LELLINI_NEW_RIG", "ARMATURE")
    modifier.object = armature
    modifier.use_deform_preserve_volume = True
    mesh.parent = armature
    mesh.parent_type = "ARMATURE"
    mesh.data.update()


def export_model(source, output, label):
    reset()
    mesh = imported_mesh(source)
    normalize_mesh(mesh)
    mesh.name = f"{label}_MESH"
    armature, bones = make_armature(label)
    bind(mesh, armature, bones)
    mesh.select_set(True)
    armature.select_set(True)
    bpy.context.view_layer.objects.active = armature
    bpy.ops.export_scene.gltf(
        filepath=output,
        export_format="GLB",
        use_selection=True,
        export_apply=False,
        export_animations=False,
        export_skins=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
    )
    print(f"EXPORTED {label}: {output} vertices={len(mesh.data.vertices)} bones={len(armature.data.bones)}")


if __name__ == "__main__":
    output_dir = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else ASSETS
    for label in ("LELLA", "LILO"):
        export_model(os.path.join(ASSETS, f"{label}.glb"), os.path.join(output_dir, f"{label}-arena.glb"), label)
