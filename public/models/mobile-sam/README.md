# MobileSAM

The model behind the Outline method. It is not part of Findspot's own code and keeps its own licence.

- **Model:** MobileSAM, by Chaoning Zhang and others (2023), <https://arxiv.org/abs/2306.14289>. It is a small version of Segment Anything, by Alexander Kirillov and others at Meta AI (2023), <https://arxiv.org/abs/2304.02643>.
- **Licence:** Apache License 2.0, in the file `LICENSE` beside this one. The code and weights are at <https://github.com/ChaoningZhang/MobileSAM>.
- **ONNX files:** exported by Acly, <https://huggingface.co/Acly/MobileSAM>, and taken from the npm package `liyu_sam` 1.0.0, which carries copies of them. The encoder there has the SHA-256 `580f5fb648ea1062c0aabc26217aed56921985f03f0cbbd852bba81d760cc749`, and the decoder with several answers has `8976b90a87ba50a6a72217a5ff994f7d25ce16f2229fcc1ed259e1294c622ffe`.
- **Changes made for Findspot:** the weights are stored as 16-bit numbers instead of 32-bit ones and turned back when the model is loaded, and the files are compressed with gzip. On 13 test pictures the outlines agreed with those of the original files by 99.9% on average.
