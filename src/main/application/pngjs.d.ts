declare module "pngjs" {
  type PngImage = { width: number; height: number; data: Buffer };
  export const PNG: {
    sync: {
      read(bytes: Buffer): PngImage;
      write(image: PngImage): Buffer;
    };
  };
}
