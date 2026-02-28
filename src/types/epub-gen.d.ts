declare module 'epub-gen' {
  class Epub {
    constructor(options: unknown, output: string);
    promise: Promise<void>;
  }

  export default Epub;
}
