declare module "@mercuryworkshop/wisp-js/server" {
  import type { IncomingMessage } from "node:http";
  import type { Duplex } from "node:stream";

  export const server: {
    routeRequest(request: IncomingMessage, socket: Duplex, head: Buffer): void;
    options: {
      allow_direct_ip: boolean;
      allow_private_ips: boolean;
      allow_loopback_ips: boolean;
      allow_udp_streams: boolean;
      allow_tcp_streams: boolean;
      port_whitelist: Array<number | [number, number]> | null;
      stream_limit_per_host: number;
      stream_limit_total: number;
    };
  };

  export const logging: {
    ERROR: number;
    set_level(level: number): void;
  };
}
