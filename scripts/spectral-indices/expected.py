"""Works every formula of the catalogue out as it stands there, for tests/unit/library.test.ts to compare Findspot's with.

    python3 -I scripts/spectral-indices/expected.py <spectral-indices-dict.json> > tests/unit/fixtures/awesome-values.json

It shares nothing with Findspot: neither its formula reader nor the list in texts.mjs that puts the names of the bands
into Findspot's words. The formulas are somebody else's text, so they are read as sums and never run as a program.
"""

import ast
import json
import math
import operator
import sys

# Reflectance in the letters of the catalogue, heat in kelvin, and radar as plain strength. The ground is made up.
GROUND = [
    {"A": 0.021, "B": 0.034, "G1": 0.046, "G": 0.058, "Y": 0.049, "R": 0.033, "RE1": 0.087, "N": 0.351, "N2": 0.362, "RE2": 0.243, "RE3": 0.318, "S1": 0.162, "S2": 0.073, "T": 296.4, "VV": 0.158, "VH": 0.0398},
    {"A": 0.092, "B": 0.113, "G1": 0.141, "G": 0.163, "Y": 0.204, "R": 0.222, "RE1": 0.251, "N": 0.312, "N2": 0.321, "RE2": 0.274, "RE3": 0.293, "S1": 0.394, "S2": 0.341, "T": 314.8, "VV": 0.0501, "VH": 0.0063},
    {"A": 0.061, "B": 0.057, "G1": 0.047, "G": 0.041, "Y": 0.027, "R": 0.022, "RE1": 0.015, "N": 0.011, "N2": 0.0098, "RE2": 0.0125, "RE3": 0.0117, "S1": 0.007, "S2": 0.004, "T": 291.6, "VV": 0.0099, "VH": 0.0016},
    {"A": 0.121, "B": 0.133, "G1": 0.136, "G": 0.142, "Y": 0.153, "R": 0.157, "RE1": 0.166, "N": 0.193, "N2": 0.197, "RE2": 0.177, "RE3": 0.186, "S1": 0.214, "S2": 0.192, "T": 311.2, "VV": 0.501, "VH": 0.0794},
    {"A": 0.036, "B": 0.042, "G1": 0.047, "G": 0.052, "Y": 0.056, "R": 0.063, "RE1": 0.071, "N": 0.094, "N2": 0.0987, "RE2": 0.0762, "RE3": 0.0835, "S1": 0.173, "S2": 0.204, "T": 318.9, "VV": 0.0447, "VH": 0.0079},
]

SUMS = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul, ast.Div: operator.truediv, ast.Pow: operator.pow}
CALLS = {"log": math.log, "exp": math.exp, "tanh": math.tanh, "sqrt": math.sqrt, "abs": abs, "max": max, "min": min}


def work_out(node, names):
    if isinstance(node, ast.Expression):
        return work_out(node.body, names)
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
        return float(node.value)
    if isinstance(node, ast.Name):
        return names[node.id]
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub):
        return -work_out(node.operand, names)
    if isinstance(node, ast.BinOp):
        return SUMS[type(node.op)](work_out(node.left, names), work_out(node.right, names))
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name):
        return CALLS[node.func.id](*(work_out(a, names) for a in node.args))
    raise ValueError(ast.dump(node))


def value(formula, names):
    try:
        v = work_out(ast.parse(formula, mode="eval"), names)
    except (ZeroDivisionError, OverflowError):
        return None
    except ValueError as e:
        if "math domain" in str(e):
            return None
        raise
    # The root of a negative number is a complex one in Python.
    return None if isinstance(v, complex) or not math.isfinite(v) else v


indices = json.load(open(sys.argv[1], encoding="utf-8"))["SpectralIndices"]
values = {}
# The papers of these worked with the numbers from 0 to 255 in which older Landsat images came. In its heat band 0 is 240 K and 255 is
# 322 K, and in its light bands 255 is a reflectance of 0.5.
COUNTED = {"EBBI", "NDBaI", "NBLI", "NBLIOLI", "DBI"}


def counts(g):
    return {k: (v - 240) / 82 * 255 if k == "T" else v / 0.5 * 255 for k, v in g.items()}


for key, x in indices.items():
    constants = {k: float(c["default_value"]) for k, c in x["constants"].items() if isinstance(c.get("default_value"), (int, float))}
    try:
        ground = [counts(g) for g in GROUND] if key in COUNTED else GROUND
        values[key] = [value(x["formula"], {**constants, **g, "T1": g["T"]}) for g in ground]
    except KeyError:
        # A band that none of the images has, or a number that the catalogue leaves open.
        continue
json.dump({"ground": GROUND, "values": values}, sys.stdout, indent=None, separators=(",", ":"))
print()
