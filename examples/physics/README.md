# T10 coupon and mission worker

Run from the repository root with Python and SciPy installed. The output directory must be new and its parent must exist.

```powershell
& 'D:/Projects/Hardcode/.venv/Scripts/python.exe' -m hardcode.physics examples/physics/coupon.json runs/t10-coupon
node --test tests/physics.test.mjs
```

Create `runs` first if needed. Set `HARDCODE_PYTHON` to select a different interpreter for the Node tests.

The version 1 case uses SI units for coupon geometry, elastic modulus, and uniform transverse line load. It accepts only a clamped-free rectangular coupon. Positive load and displacement point in the same transverse direction. The ordered phase records carry unique IDs, positive durations in seconds, and nonnegative constant powers in watts. Mesh counts must double through at least three levels. The worker halves the requested time step twice.

`result.json` is the completion marker and includes check quantities, limits, tool versions, and SHA-256 hashes of written artifacts. Exit 0 means the numerical checks passed. Exit 1 means they completed and at least one failed. Exit 2 means the attempt could not complete, for example due to invalid input, an unavailable solver, or an existing output directory. An existing directory retains its evidence. Retry with a fresh directory. An interrupted attempt can leave partial artifacts without a completion marker.

| Artifact | Contents |
| --- | --- |
| `case.json` | Byte-for-byte request |
| `solver-input.json` | Validated inputs, constraints, mesh counts, and time steps |
| `structural-raw.json` | Mesh coordinates, connectivity, element stiffness and loads, assembled load, displacements, residuals, reactions, and analytical benchmark |
| `mission-raw.json` | Phase-local interval edges and energy at each time step, per-phase subtotals, and analytical energy |
| `result.json` | Outcome, checks, and finest-resolution quantities |

Each beam element uses cubic Hermite transverse displacement and rotation DOFs, stored in that order per node. The units are m and rad for displacement and N and N·m for loads and residuals. SciPy solves the assembled sparse equilibrium equations with both root DOFs fixed. Reaction checks use the full-system residual. For length \(L\), modulus \(E\), rectangular inertia \(I = bt^3/12\), and line load \(q\), the independent tip benchmark is \(qL^4/(8EI)\) and the root outer-fiber stress benchmark is \(qL^2t/(4I)\). Finest-mesh benchmark error and the last refinement change are normalized by the analytical magnitude. Clamp checks require exact zero, and the worker limits tip displacement to 2% of length as a small-deflection screen. The example freezes the remaining tolerances for numerical replay. They are not hardware acceptance limits.

The mission midpoint calculation clips intervals at phase boundaries. For constant phase power this is exact in real arithmetic, so refinement checks phase handling and floating-point consistency. The analytical comparison uses \(\sum P_i t_i / 3600\) Wh.

This synthetic manufactured-part model represents a straight rectangular mount coupon with an ideal clamp. Its evidence covers the numerical model and prescribed energy only. Physical coupon calibration, joints, material allowables, assembly loads, vibration, battery behavior, and image stability require separate evidence.
