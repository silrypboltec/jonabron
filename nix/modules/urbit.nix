{ config, lib, pkgs, inputs, ... }:
let
  cfg = config.services.urbit;
  urbitPkg =
    if cfg.sovbus
    then inputs.jonabron.packages.x86_64-linux.sovbus
    else inputs.jonabron.packages.x86_64-linux.urbit;
  defaultPierPath = "/home/${cfg.user}/urbit/${cfg.shipName}";
in
{
  options.services.urbit = {
    enable = lib.mkEnableOption "Urbit ship + Tailscale + Caddy reverse proxy";
    shipName = lib.mkOption {
      type = lib.types.str;
      example = "sampel-palnet";
      default = "silryp-boltec";
      description = "Ship name without the leading ~";
    };
    user = lib.mkOption {
      type = lib.types.str;
      default = "puppy";
      description = "Unix user that owns and runs the ship";
    };
    group = lib.mkOption {
      type = lib.types.str;
      default = "users";
      description = "Group for the pier directory and service";
    };
    pierPath = lib.mkOption {
      type = lib.types.path;
      default = defaultPierPath;
      defaultText = "/home/\${user}/urbit/\${shipName}";
      description = "Absolute path to the pier directory";
    };
    httpPort = lib.mkOption {
      type = lib.types.port;
      default = 8080;
      description = "Local HTTP port Urbit listens on (proxied by Caddy)";
    };
    amesPort = lib.mkOption {
      type = lib.types.port;
      default = 34343;
      description = "Ames UDP port. Leave closed in the firewall unless you want direct peer connections";
    };
    sovbus = lib.mkOption {
      type = lib.types.bool;
      default = false;
      description = "Use the sovbus binary from jonabron instead of the normal urbit binary";
    };
    extraArgs = lib.mkOption {
      type = lib.types.listOf lib.types.str;
      default = [ ];
      example = [ "--loom 31 --snap-time 25" ];
      description = "Additional arguments passed to the urbit/sovbus binary";
    };
    domain = lib.mkOption {
      type = lib.types.str;
      example = "urbit.example.com";
      description = "Domain (Cloudflare) that will reverse-proxy to the ship";
    };
    cloudflareApiTokenFile = lib.mkOption {
      type = lib.types.nullOr lib.types.path;
      default = null;
      description = "Path to a file containing a Cloudflare API token with Zone.DNS edit permissions";
    };
    enableCloudflareTunnel = lib.mkOption {
      type = lib.types.bool;
      default = true;
      description = "Run a Cloudflare Tunnel so no inbound ports are required";
    };
    tunnelTokenFile = lib.mkOption {
      type = lib.types.nullOr lib.types.path;
      default = null;
      description = "Path to the Cloudflare Tunnel token file";
    };
    enableTailscale = lib.mkOption {
      type = lib.types.bool;
      default = true;
      description = "Enable the Tailscale service";
    };
  };
  config = lib.mkIf cfg.enable {
    assertions = [
      {
        assertion = cfg.cloudflareApiTokenFile != null;
        message = "services.urbit.cloudflareApiTokenFile must be set when using Caddy DNS-01";
      }
      {
        assertion = !cfg.enableCloudflareTunnel || cfg.tunnelTokenFile != null;
        message = "services.urbit.tunnelTokenFile must be set when enableCloudflareTunnel is true";
      }
    ];
    services.tailscale.enable = cfg.enableTailscale;
    networking.firewall.allowedUDPPorts = lib.mkIf false [ cfg.amesPort ];
    systemd.services.urbit = {
      description = "Urbit ship ~${cfg.shipName}${lib.optionalString cfg.sovbus " (sovbus)"}";
      after = [ "network-online.target" ] ++ lib.optional cfg.enableTailscale "tailscaled.service";
      wants = [ "network-online.target" ];
      wantedBy = [ "multi-user.target" ];
      serviceConfig = {
        Type = "simple";
        User = cfg.user;
        Group = cfg.group;
        WorkingDirectory = "/home/${cfg.user}";
        Restart = "on-failure";
        RestartSec = "10s";

        ExecStart = lib.concatStringsSep " " (
          [
            "${urbitPkg}/bin/${if cfg.sovbus then "sovbus" else "urbit"}"
            "-p" (toString cfg.amesPort)
            "--http-port" (toString cfg.httpPort)
          ]
          ++ cfg.extraArgs
          ++ [ cfg.pierPath ]
        );
      };
    };
    systemd.tmpfiles.rules = [
      "d ${cfg.pierPath} 0750 ${cfg.user} ${cfg.group} - -"
    ];
    services.caddy = {
      enable = true;
      package = pkgs.caddy.withPlugins {
        plugins = [ "github.com/caddy-dns/cloudflare@v0.2.1" ];
        # First build will fail and print the correct hash — paste it here
        hash = "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";
      };
      environmentFile = cfg.cloudflareApiTokenFile;
      virtualHosts."${cfg.domain}" = {
        extraConfig = ''
          tls {
            dns cloudflare {env.CLOUDFLARE_API_TOKEN}
          }

          reverse_proxy 127.0.0.1:${toString cfg.httpPort} {
            header_up Host {host}
            header_up X-Real-IP {remote_host}
            header_up X-Forwarded-For {remote_host}
            header_up X-Forwarded-Proto {scheme}
          }

          encode gzip
          header {
            Strict-Transport-Security "max-age=31536000; includeSubDomains; preload"
            X-Content-Type-Options nosniff
            Referrer-Policy strict-origin-when-cross-origin
          }
        '';
      };
    };
    systemd.services.cloudflared = lib.mkIf cfg.enableCloudflareTunnel {
      description = "Cloudflare Tunnel";
      after = [ "network-online.target" ];
      wantedBy = [ "multi-user.target" ];
      serviceConfig = {
        ExecStart = "${pkgs.cloudflared}/bin/cloudflared tunnel --no-autoupdate run --token-file ${cfg.tunnelTokenFile}";
        Restart = "on-failure";
        RestartSec = "5s";
        DynamicUser = true;
      };
    };
  };
}
