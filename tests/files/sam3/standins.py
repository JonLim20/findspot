"""Makes tiny stand-ins for the Find by name model, with the same inputs and outputs, so that the browser tests need no large download.

The stand-in "reader" keeps only how bright each place is. The "finder" cuts the picture into 200 fields and marks what is
brighter than a limit in each. A word's limit is the first number of its reading. An example's limit is a little under the
brightness inside its box. Run: python standins.py (needs numpy and onnx)."""
import gzip, hashlib, json, os, struct
import numpy as np, onnx
from onnx import TensorProto as T, helper as h, numpy_helper as nh

HERE = os.path.dirname(os.path.abspath(__file__))
f32, i64 = T.FLOAT, T.INT64
num = lambda name, v, kind="f4": nh.from_array(np.array(v, kind), name)
def model(nodes, inputs, outputs, init):
    g = h.make_graph(nodes, "standin", [h.make_tensor_value_info(n, t, s) for n, t, s in inputs], [h.make_tensor_value_info(n, f32, s) for n, s in outputs], init)
    m = h.make_model(g, opset_imports=[h.make_opsetid("", 18)]); m.ir_version = 10
    return m
def save(name, data):
    with open(os.path.join(HERE, name), "wb") as f: f.write(gzip.compress(data, 9, mtime=0) if name.endswith(".gz") else data)

# The one weight of the reader lies in a file of its own, as the real ones do.
weights = b"padding." + struct.pack("<f", 1.0)
save("reader.weights", weights)
one = onnx.TensorProto(name="one", data_type=f32, dims=[1], data_location=T.EXTERNAL)
for k, v in (("location", "reader.weights"), ("offset", "8"), ("length", "4")): e = one.external_data.add(); e.key, e.value = k, v
nodes, outs = [h.make_node("Mul", ["pixel_values", "one"], ["same"]), h.make_node("ReduceMean", ["same", "ax"], ["grey"], keepdims=1)], []
init = [one, num("ax", [1], "i8")]
for i, s in enumerate((288, 144, 72)):
    init += [num(f"size{i}", [1, 1, s, s], "i8"), num(f"wide{i}", [1, 256, s, s], "i8")]
    nodes += [h.make_node("Resize", ["grey", "", "", f"size{i}"], [f"small{i}"], mode="linear"), h.make_node("Expand", [f"small{i}", f"wide{i}"], [f"f{i}"])]
    outs.append((f"f{i}", [1, 256, s, s]))
save("reader.onnx.gz", model(nodes, [("pixel_values", f32, [1, 3, 1008, 1008])], outs, init).SerializeToString())

# 20 fields across and 10 down.
down = np.zeros((200, 288, 1), "f4"); across = np.zeros((200, 1, 288), "f4")
for n in range(200):
    r, c = divmod(n, 20); ys = np.arange(288) * 10 // 288 == r; xs = np.arange(288) * 20 // 288 == c
    down[n, ys, 0] = 1; across[n, 0, xs] = 1
init = [num("down", down), num("across", across), num("first", [0, 0, 0], "i8"), num("ends", [1, 288, 288], "i8"), num("on", [1, 2, 3], "i8"), num("b0", [32, 0], "i8"), num("b1", [33, 1], "i8"), num("w0", [0, 0], "i8"), num("w1", [1, 1], "i8"), num("tok", [1, 2], "i8"),
        num("m0", [32], "i8"), num("m1", [33], "i8"), num("max", [1, 2], "i8"), num("shape", [1, 200, 288, 288], "i8"), num("row", [1, 200], "i8"), num("steep", 12.0), num("start", 0.9), num("unit", 1.0), num("sq", [1], "i8"), num("plane", [288, 288], "i8")]
nodes = [h.make_node("Slice", ["f0", "first", "ends", "on"], ["bright1"]), h.make_node("Reshape", ["bright1", "plane"], ["bright"]),
         h.make_node("Slice", ["prompt", "w0", "w1", "tok"], ["word"]), h.make_node("Slice", ["prompt", "b0", "b1", "tok"], ["box"]),
         h.make_node("Slice", ["mask", "m0", "m1", "sq"], ["hasbox"]), h.make_node("Cast", ["hasbox"], ["boxed"], to=T.BOOL),
         h.make_node("Where", ["boxed", "box", "word"], ["limit"]), h.make_node("Sub", ["bright", "limit"], ["over"]),
         h.make_node("Mul", ["down", "across"], ["inside"]), h.make_node("Mul", ["inside", "over"], ["there"]), h.make_node("Sub", ["unit", "inside"], ["out"]), h.make_node("Sub", ["there", "out"], ["cells"]),
         h.make_node("Reshape", ["cells", "shape"], ["masks"]), h.make_node("ReduceMax", ["cells", "max"], ["best"], keepdims=0), h.make_node("Mul", ["best", "steep"], ["steeper"]), h.make_node("Sub", ["steeper", "start"], ["strong"]), h.make_node("Reshape", ["strong", "row"], ["logits"]),
         h.make_node("Constant", [], ["presence"], value=num("p", [[9.0]])), h.make_node("Constant", [], ["boxes"], value=num("b", np.zeros((1, 200, 4), "f4")))]
extra = {"f1": [1, 256, 144, 144], "f2": [1, 256, 72, 72]}
save("finder.onnx.gz", model(nodes, [("f0", f32, [1, 256, 288, 288]), *[(k, f32, v) for k, v in extra.items()], ("prompt", f32, [1, 41, 256]), ("mask", i64, [1, 41])],
     [("logits", [1, 200]), ("presence", [1, 1]), ("boxes", [1, 200, 4]), ("masks", [1, 200, 288, 288])], init).SerializeToString())

# How bright it is inside each box, less a little.
init = [num("a", [0], "i8"), num("b", [1], "i8"), num("ax", [1], "i8"), num("plane", [72, 72], "i8"), num("rows", [8, 1], "i8"), num("less", 0.15), num("wide", [1, 9, 256], "i8"), num("list", [1, 9, 1], "i8"), num("sq", [1, 2], "i8"), num("zero", [[0.0]])]
nodes = [h.make_node("Slice", ["seen", "a", "b", "ax"], ["s1"]), h.make_node("Reshape", ["s1", "plane"], ["s"]), h.make_node("Transpose", ["across"], ["acrossT"], perm=[0, 2, 1]), h.make_node("MatMul", ["s", "acrossT"], ["m1"]), h.make_node("MatMul", ["down", "m1"], ["m2"]),
         h.make_node("ReduceMean", ["m2", "sq"], ["mean"], keepdims=0), h.make_node("Reshape", ["mean", "rows"], ["r"]), h.make_node("Sub", ["r", "less"], ["lim"]), h.make_node("Concat", ["lim", "zero"], ["nine"], axis=0), h.make_node("Reshape", ["nine", "list"], ["l"]), h.make_node("Expand", ["l", "wide"], ["shown"])]
save("examples.onnx.gz", model(nodes, [("seen", f32, [1, 256, 72, 72]), ("boxes", f32, [1, 8, 4]), ("labels", i64, [1, 8]), ("mask", i64, [1, 8]), ("across", f32, [8, 7, 72]), ("down", f32, [8, 7, 72])], [("shown", [1, 9, 256])], init).SerializeToString())

# Every word that is typed gets the same limit. The numbers of its pieces do not matter here.
init = [num("limit", np.full((1, 16, 256), 0.55, "f4")), num("none", 0.0), num("two", [2], "i8")]
nodes = [h.make_node("Cast", ["ids"], ["x"], to=f32), h.make_node("Unsqueeze", ["x", "two"], ["y"]), h.make_node("Mul", ["y", "none"], ["z"]), h.make_node("Add", ["limit", "z"], ["said"])]
save("words.onnx.gz", model(nodes, [("ids", i64, [1, 16]), ("mask", i64, [1, 16])], [("said", [1, 16, 256])], init).SerializeToString())
save("vocabulary.json.gz", json.dumps({"pieces": ["b", "r", "i", "g", "h", "t</w>"], "merges": []}).encode())

ready = {"visual": 0.0, "mound": 0.7, "pyramid": 9.0}
head = json.dumps({"depth": 256, "words": [[w, 3] for w in ready]}).encode()
save("ready.bin.gz", struct.pack("<I", len(head)) + head + b"".join(np.full((3, 256), v, "f2").tobytes() for v in ready.values()))
print("reader.weights", len(weights), hashlib.sha256(weights).hexdigest(), {f: os.path.getsize(os.path.join(HERE, f)) for f in sorted(os.listdir(HERE))})
