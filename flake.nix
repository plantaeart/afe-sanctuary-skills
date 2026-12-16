{
  description = "afe-sanctuary-skills dev shell (uv, node, shellcheck, gitleaks, zizmor, gh)";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs = { self, nixpkgs }:
    let
      systems = [ "x86_64-linux" "aarch64-linux" "aarch64-darwin" ];
      forAllSystems = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
    in
    {
      devShells = forAllSystems (pkgs: {
        default = pkgs.mkShell {
          packages = [ pkgs.nodejs_26 pkgs.uv pkgs.just pkgs.shellcheck pkgs.gitleaks pkgs.zizmor pkgs.gh ];
        };
      });
    };
}
