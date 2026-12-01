declare module "qrcode-terminal" {
  interface QrCodeOptions {
    small?: boolean;
  }
  const qrcode: {
    generate(text: string, options: QrCodeOptions, callback: (code: string) => void): void;
  };
  export default qrcode;
}
