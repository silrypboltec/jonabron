# lookinglass
## Wrapped Local Urbit Web-Desks
Electron wrapper for the localhost apps served by your running ship/pier. Default apps listed in `~/.lookinglass/deskns.md` (created on first run as a copy of the bundled `urbitapps.md`). Each app opens in its own window; all windows share one login session.

# Installation
## Flakes
Add the [jonabron](https://github.com/silrypboltec/jonabron) channel to your flake inputs, pass it through the outputs (and inherit the inputs), and then add it to your users packages (or global environment packages).
```nix
{
  inputs = {
    jonabron.url = "github:librepup/jonabron";
  };
  outputs = inputs@{ self, nixpkgs, jonabron, ... }:
  {
    nixosConfigurations.<hostname> = nixpkgs.lib.nixosSystem {
      specialArgs = {
        inherit inputs;
      };
      modules = [
        # Your Modules ...
        (
          { config, pkgs, lib, ... }:
          {
            users.users.<username> = {
              packages = with pkgs; [
                inputs.jonabron.packages.x86_64-linux.lookinglass
              ];
            };
            system.stateVersion = "26.05";
          }
        )
      ];
    };
  };
}
```

## Standalone
The `lookinglass` directory is a self-contained flake (x86_64 Linux, with flakes enabled). From inside it, build and run with either of the following.
```bash
nix-build && ./result/bin/lookinglass
```
```bash
nix run
```

# Usage
## Ship/Pier
Start `lookinglass` and pick one of the three options in the main menu. Ships started by lookinglass run in the background, and keep running after you close it.

### Jumpstarting
First boot of a planet. Press `Jumpstart`, enter the planet name (like `~nolrus-binzod`), choose your `.key` file, and press `Launch`. The key is copied to `~/.lookinglass/keys`, and the pier is created in `~/.lookinglass/ships` by running:
```bash
sovbus --http-port 8080 -t -w <~planet-name> -k <keyfile>
```
The first boot can take several minutes.

### Booting
Start an existing pier. Press `Boot` and pick one of the piers in `~/.lookinglass/ships`, which runs:
```bash
sovbus --http-port 8080 --ames-port 34343 --loom 33 --snap-time 25 -t ~/.lookinglass/ships/<ship-name>
```
Port `8080` must be free for both `Jumpstart` and `Boot`.

### Attaching
Use a ship that is already running. Press `Attach` and enter its HTTP port. lookinglass checks that an Urbit answers there, and then uses that port for all apps.

## Apps
Click an app to open it in its own window.
 - `Search`: Filter Apps by Name.
 - `+`: Add an App by Name and Path (e.g. `/apps/graph-viz`), if it Exists on your Ship.
 - `Authenticate`: Open the Login Page of your Ship.
 - `Refresh`: Check the Status of every App again.
 - `Menu`: Return to the Main Menu.
 - `Stealth`: Hide the Main Window while an App is Open.
 - `Shutdown`: Shut Down the Running Ship/Pier.

Right-click an app for more options.
 - `Delete`: Remove the App from the Menu. Its Line in `deskns.md` is Commented Out, nothing is Uninstalled.
 - `Unchain`: Allow the App to be Launched on its Own.

Log in with `Authenticate` before adding an app which requires a login.

## Unchained Apps
After choosing `Unchain` on an app, it can be launched directly from your terminal or application launcher. It stays in the app menu too.
```bash
lookinglass --unchained groups
```
This opens only that app, and gives you your terminal back, while lookinglass keeps running in the system tray. If no ship is running or you are not logged in, the main window opens first, and closes once you are.

To stop the ship and exit lookinglass, run it without an app name.
```bash
lookinglass --unchained
```

## CLI
 - `<app>...`: Open one or more Apps in their own Windows.
 - `--unchained <app>...`: Open Unchained Apps on their Own, in the Background.
 - `--unchained`: Stop the Unchained Ship/Pier and Exit.
 - `--help`, `-h`: Show Help Message.
 - `--check`: Check and Print the Status of every App/Desk.

# Files
Everything lives in `~/.lookinglass`.
 - `deskns.md`: Your App List, a Markdown Table of URLs and Names.
 - `unchained/<app>.md`: URL of each Unchained App.
 - `GLASS_IS_UNCHAINED`: Present during an Unchained Session.
 - `keys/`: Copies of your Key Files.
 - `ships/`: Your Piers.
 - `logs/`: Logs of your Ships and of Background Launches.
