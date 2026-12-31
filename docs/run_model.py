"""Runs a model that was saved from Findspot (Teach or Group) on an image, outside Findspot.

    pip install numpy onnxruntime rasterio
    python run_model.py model.onnx image-bands.tif map.tif

The image needs the same bands as the one the model learned from, in the same order and units. The easiest way to get
such a file is "Image bands" on Findspot's Download step. The map holds 0 where there is no data, and otherwise the
number of the class. For a model from Teach, a second band holds 1 where the map is unreliable.
"""
import json
import sys

import numpy as np
import onnxruntime
import rasterio
from rasterio.windows import Window

TILE = 512  # The model takes squares of this size.
MARGIN = 16  # Texture looks at the ground around a pixel, so tiles overlap by this much on every side.


def main(model_file, image_file, map_file):
    model = onnxruntime.InferenceSession(model_file)
    about = json.loads(model.get_modelmeta().custom_metadata_map["findspot"])
    print("Looks at:", ", ".join(about["used"]), "| units:", about["image"]["units"])
    print("Classes:", ", ".join(f"{i} {c['name']}" for i, c in enumerate(about["classes"], 1)))
    wanted = model.get_inputs()[0].shape[1]
    with rasterio.open(image_file) as image:
        if image.count != wanted:
            slope = ["the slope of the ground in degrees"] if about.get("slope") else []
            sys.exit(f"The model needs {wanted} bands ({', '.join([b['key'] for b in about['bands']] + slope)}), and this image has {image.count}.")
        profile = dict(driver="GTiff", width=image.width, height=image.height, crs=image.crs, transform=image.transform)
        with rasterio.open(map_file, "w", count=len(model.get_outputs()), dtype="uint8", nodata=0, compress="deflate", **profile) as out:
            step = TILE - 2 * MARGIN
            for top in range(0, image.height, step):
                for left in range(0, image.width, step):
                    window = Window(left - MARGIN, top - MARGIN, TILE, TILE)
                    tile = image.read(window=window, boundless=True, masked=True, fill_value=0).astype("float32").filled(np.nan)
                    votes, *unreliable = model.run(None, {"bands": tile[None]})
                    layers = [votes[0].argmax(axis=0), *(u[0, 0] for u in unreliable)]
                    rows, cols = min(step, image.height - top), min(step, image.width - left)
                    inner = np.stack(layers)[:, MARGIN : MARGIN + rows, MARGIN : MARGIN + cols]
                    out.write(inner.astype("uint8"), window=Window(left, top, cols, rows))
            out.write_colormap(1, {0: (0, 0, 0, 0), **{i: tuple(bytes.fromhex(c["color"][1:])) for i, c in enumerate(about["classes"], 1)}})
    print("Saved", map_file)


if __name__ == "__main__":
    main(*sys.argv[1:4])
