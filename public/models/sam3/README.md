# SAM 3, for Find by name

The model behind the Find by name method. It is not part of Findspot's own code and keeps its own licence.

- **Model:** SAM 3 (Segment Anything with Concepts), by Nicolas Carion and others at Meta (2026), <https://arxiv.org/abs/2511.16719>. The small word reader is from SAM3-LiteText, by Chengxi Zeng and others (2026), <https://arxiv.org/abs/2602.12173>.
- **Licence:** the SAM License by Meta, in the file `LICENSE` beside this one. It is not an open source licence. Whoever uses or passes on these files agrees to it. It allows commercial use. It forbids military, nuclear, espionage and weapons uses, and asks you to name SAM 3 in anything you publish with it. The authors of SAM3-LiteText put their work under the Apache License 2.0, in the file `LICENSE-LITETEXT`.

## The files

| File | What it does | Where it comes from |
| --- | --- | --- |
| `reader.onnx.gz` | The plan of the half that reads pictures. Its weights are not here | Made from `vision_encoder_q4.onnx`, see below |
| `finder.onnx.gz` | Finds and outlines what fits the word or the example | SAM3-LiteText S0 |
| `examples.onnx.gz` | Turns boxed examples into the model's numbers | The same |
| `words.onnx.gz` | Turns words into the model's numbers | SAM3-LiteText S0, its own small reader |
| `vocabulary.json.gz` | The pieces into which words are cut | `tokenizer.json` beside `vision_encoder_q4.onnx` |
| `ready.bin.gz` | The numbers for the common words that the app suggests, made beforehand with the full word reader of SAM 3 | `text_encoder_q4.onnx`, beside `vision_encoder_q4.onnx` |

The weights of the half that reads pictures are 352 MB, too large for this repository. The browser reads them from where they were published: `onnx/vision_encoder_q4.onnx` in <https://huggingface.co/ai-babai/sam3-text-onnx>, commit `ace12d73da1617d09bd694a69f8e1f3763c75afc`, SHA-256 `0a49a08c56a5fdecd6d3b78c9a0fad458e68fe94adf4c4aa29701e8174e2c276`. Findspot checks this fingerprint before it uses the file. SAM3-LiteText S0 comes from <https://huggingface.co/vil-uob/sam3-litetext-s0>, commit `b09766e54f5d2eba021119ec7feff13e74c0f8fc`.

## Changes made for Findspot

- **The plan of the picture reader** was rearranged and points to the weights inside the published file. All sums that never change were done beforehand. Its answers are the same to the last digit on a processor, and the most memory it needs fell from 5.1 to 1.5 GB.
- **The finder, the example reader and the word reader** were written out again as ONNX files with fixed sizes, and their weights stored as 8-bit numbers. On an aerial photo of Moundville they marked the same 17 mounds as with 32 bits, and the outlines overlapped by 99.8%.
- **Large steps were cut into slices.** Where the reader and the finder compare every place with every other, they asked for up to 1.7 GB in one piece. In slices, no piece is larger than 110 MB. Every graphics card that a browser offers must allow pieces of 128 MB.
- **What lies in a boxed example** is averaged with two small tables that Findspot works out (`strips` in `src/core/named.ts`), because the usual step for this, RoI align, does not run on a graphics card in the browser. The unit tests compare it with the original.
- The files are compressed with gzip.

`src/core/commonWords.ts` holds the words in `ready.bin.gz`. A word that is added there needs a new reading in the file, and a unit test says so.
