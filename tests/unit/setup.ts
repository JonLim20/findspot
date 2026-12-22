// geotiff.js reads files through FileReader, which browsers have and Node does not.
if (!('FileReader' in globalThis)) {
  class FileReaderShim {
    result: ArrayBuffer | null = null;
    onload: ((e: { target: FileReaderShim }) => void) | null = null;
    onerror: ((e: unknown) => void) | null = null;
    onabort: ((e: unknown) => void) | null = null;
    readAsArrayBuffer(blob: Blob): void {
      blob.arrayBuffer().then(
        (b) => {
          this.result = b;
          this.onload?.({ target: this });
        },
        (e) => this.onerror?.(e),
      );
    }
  }
  Object.assign(globalThis, { FileReader: FileReaderShim });
}
