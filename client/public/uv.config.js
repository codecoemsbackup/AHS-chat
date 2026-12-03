self.__uv$config = {
  prefix: "/uv/",
  encodeUrl: Ultraviolet.codec.xor.encode,
  decodeUrl: Ultraviolet.codec.xor.decode,
  handler: "/ultraviolet/uv.handler.js",
  client: "/ultraviolet/uv.client.js",
  bundle: "/ultraviolet/uv.bundle.js",
  config: "/uv.config.js",
  sw: "/ultraviolet/uv.sw.js",
};
