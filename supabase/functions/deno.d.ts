// Minimal Deno global typing so the shared sources type-check in the Node toolchain as well.
declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): unknown;
};
