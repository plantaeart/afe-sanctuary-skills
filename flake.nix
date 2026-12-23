{
  description = "afe-sanctuary-skills dev shell (uv, node, typescript, shellcheck, gitleaks, zizmor, gh, a Linux desktop to picture)";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs = { self, nixpkgs }:
    let
      systems = [ "x86_64-linux" "aarch64-linux" "aarch64-darwin" ];
      forAllSystems = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
    in
    {
      devShells = forAllSystems (pkgs: {
        default = pkgs.mkShell {
          packages = [ pkgs.nodejs_26 pkgs.typescript_5 pkgs.uv pkgs.just pkgs.shellcheck pkgs.gitleaks pkgs.zizmor pkgs.gh ]
            # The desktop driver of afe-screenshots, and foot as the window its test pictures
            ++ pkgs.lib.optionals pkgs.stdenv.hostPlatform.isLinux [
              pkgs.bubblewrap pkgs.sway pkgs.grim pkgs.wtype pkgs.foot (pkgs.python3.withPackages (py: [ py.pillow ]))
              (pkgs.tesseract.override { enableLanguages = [ "eng" ]; })
            ];
          SHOTS_LIBWAYLAND = pkgs.lib.optionalString pkgs.stdenv.hostPlatform.isLinux "${pkgs.wayland}/lib/libwayland-client.so.0";
          # afe-spec's symbol tests load the compiler API from here (a project normally brings its own)
          SPEC_TYPESCRIPT = "${pkgs.typescript_5}/lib/node_modules/typescript";
        };
      });
    };
}
