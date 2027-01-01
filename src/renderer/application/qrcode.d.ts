declare module "qrcode" {
  const QRCode: {
    create(
      value: string,
      options: { errorCorrectionLevel: "H" | "Q" | "M"; version?: number }
    ): {
      version: number;
      modules: {
        size: number;
        get(row: number, column: number): number;
        isReserved(row: number, column: number): boolean;
      };
    };
    toBuffer(
      value: string,
      options: {
        type: "png";
        errorCorrectionLevel: "H";
        margin: number;
        width: number;
        color: { dark: string; light: string };
      }
    ): Promise<Buffer>;
    toDataURL(
      value: string,
      options: { margin: number; width: number; errorCorrectionLevel: "M" }
    ): Promise<string>;
  };
  export default QRCode;
}
