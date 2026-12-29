"""Small OCP solids. All coordinates are millimetres."""

from collections import Counter
from math import isfinite
from struct import iter_unpack, unpack_from

from OCP.BRepAlgoAPI import BRepAlgoAPI_Cut, BRepAlgoAPI_Fuse
from OCP.BRepCheck import BRepCheck_Analyzer
from OCP.BRepGProp import BRepGProp
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.BRepPrimAPI import BRepPrimAPI_MakeBox, BRepPrimAPI_MakeCylinder
from OCP.gp import gp_Ax2, gp_Dir, gp_Pnt
from OCP.GProp import GProp_GProps
from OCP.IFSelect import IFSelect_RetDone
from OCP.STEPControl import STEPControl_AsIs, STEPControl_Reader, STEPControl_Writer
from OCP.StlAPI import StlAPI_Writer
from OCP.TopAbs import TopAbs_SOLID
from OCP.TopExp import TopExp_Explorer

from . import require


def box(x, y, z, w, d, h):
    require(min(w, d, h) > 0, "Invalid box")
    return BRepPrimAPI_MakeBox(gp_Pnt(x, y, z), w, d, h).Shape()


def cylinder(x, y, z, r, h):
    require(min(r, h) > 0, "Invalid cylinder")
    return BRepPrimAPI_MakeCylinder(
        gp_Ax2(gp_Pnt(x, y, z), gp_Dir(0, 0, 1)), r, h
    ).Shape()


def cut(a, b):
    return BRepAlgoAPI_Cut(a, b).Shape()


def fuse(a, b):
    return BRepAlgoAPI_Fuse(a, b).Shape()


def volume(shape):
    ex = TopExp_Explorer(shape, TopAbs_SOLID)
    require(ex.More() and BRepCheck_Analyzer(shape).IsValid(), "Invalid solid")
    ex.Next()
    require(not ex.More(), "Expected a single connected solid")
    p = GProp_GProps()
    BRepGProp.VolumeProperties_s(shape, p)
    require(p.Mass() > 0, "Invalid volume")
    return p.Mass()


def export(o, name, shape):
    original = volume(shape)
    path = str(o.folder / (name + ".step"))
    w = STEPControl_Writer()
    require(
        w.Transfer(shape, STEPControl_AsIs) == IFSelect_RetDone
        and w.Write(path) == IFSelect_RetDone,
        "STEP write failed",
    )
    r = STEPControl_Reader()
    require(
        r.ReadFile(path) == IFSelect_RetDone and r.TransferRoots() == 1,
        "STEP reopen failed",
    )
    require(
        abs(volume(r.OneShape()) - original) <= original * 1e-6, "STEP volume mismatch"
    )
    BRepMesh_IncrementalMesh(shape, 0.04, False, 0.25, True).Perform()
    stl = StlAPI_Writer()
    stl.ASCIIMode = False
    require(stl.Write(shape, str(o.folder / (name + ".stl"))), "STL write failed")
    validate_mesh((o.folder / (name + ".stl")).read_bytes())
    return original


def validate_mesh(data):
    require(
        len(data) >= 84 and len(data) == 84 + 50 * unpack_from("<I", data, 80)[0],
        "Invalid STL length",
    )
    edges = Counter()
    for triangle in iter_unpack("<12x9f2x", data[84:]):
        require(all(map(isfinite, triangle)), "Invalid STL coordinates")
        a, b, c = triangle[:3], triangle[3:6], triangle[6:]
        u, v = (
            tuple(x - y for x, y in zip(b, a, strict=True)),
            tuple(x - y for x, y in zip(c, a, strict=True)),
        )
        require(
            any(u[i] * v[i - 1] != v[i] * u[i - 1] for i in range(3)),
            "Invalid degenerate triangle",
        )
        edges.update([(a, b), (b, c), (c, a)])
    require(
        edges and all(n == 1 and edges[b, a] == 1 for (a, b), n in edges.items()),
        "Invalid open or non-manifold STL",
    )
