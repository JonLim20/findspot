# TIPS S/14-HR, vision encoder

The model behind the Find alike method. It is not part of Findspot's own code and keeps its own licence.

- **Model:** TIPS (Text-Image Pretraining with Spatial awareness), by Kevis-Kokitsi Maninis and others at Google DeepMind (2025), <https://arxiv.org/abs/2410.16512>. Findspot uses the smallest version, S/14 at high resolution, and only the half of it that looks at pictures.
- **Licence:** the authors put their software under the Apache License 2.0, in the file `LICENSE` beside this one, and all their other materials, which includes the weights, under Creative Commons Attribution 4.0, <https://creativecommons.org/licenses/by/4.0/>. Both are stated at <https://github.com/google-deepmind/tips>.
- **Source of the weights:** `tips_oss_s14_highres_distilled_vision.npz`, from the authors' own storage at <https://storage.googleapis.com/tips_data/v1_0/checkpoints/pytorch/tips_oss_s14_highres_distilled_vision.npz>. Its SHA-256 is `bd130bae67fc7fbc201b3161b741ed4a52022c5f3b875ce3247101a4433faa5e`.
- **Changes made for Findspot:** the network was written out again as an ONNX file that takes one picture of 448 by 448 pixels. The weights are stored as 8-bit numbers instead of 32-bit ones, with a scale for each channel, and turned back when the model is loaded. The file is compressed with gzip. On a test picture, the descriptions it gives point the same way as those of the original weights by 0.99 on average, where 1 is identical.
