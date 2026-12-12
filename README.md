# Team Late Night

Our team portfolio: one scroll-driven 3D scene. You fly through the LATE NIGHT word to a particle moon, then click a crew card to orbit to that person's 3D particle portrait.

Plain HTML, CSS and JavaScript with [Three.js](https://threejs.org/) from a CDN. There is no build step and nothing to install with npm.

## Run it

You need [Git](https://git-scm.com/) and [Python 3](https://www.python.org/).

```
git clone https://github.com/Phaleap/latenightteam.git
cd latenightteam
python -m http.server 8137
```

Open http://localhost:8137. Opening `index.html` by double-clicking won't work, because browsers block JavaScript modules loaded straight from a file.

## Update your details

The current descriptions are placeholders. Edit **only your own block** in each file, so our changes merge without conflicts.

| What | File | Where |
| --- | --- | --- |
| Profile page text | `crew-data.js` | `about`, `focus` and `toolkit` in your entry |
| Short text on your crew card | `index.html` | the last `<p>` in your `glass-card` |
| Name or role | both files | change it in both |

- Leave `id`, `photo` and `angle` as they are. The links and the camera use them.
- The text in `crew-data.js` is inside single quotes. If yours contains an apostrophe, wrap it in double quotes: `about: "I'm a developer",`.

Your profile page is at `http://localhost:8137/#crew/<id>`, where `<id>` is `minh`, `hov`, `ram` or `kruy`.

## Share your changes

You need to be a collaborator on this repo to push. Ask Minh for an invite.

Before you start editing:

```
git pull
```

When you're done, and you've checked the page in your browser:

```
git commit -am "Update my details"
git pull --rebase
git push
```

This repo is public, and so is the email address on your commits. To keep yours private, set your GitHub no-reply address from https://github.com/settings/emails before committing:

```
git config user.email "YOUR-NO-REPLY-ADDRESS"
```

## Change your photo

Send the new photo to Minh. The original photos are kept out of this public repo, and the portrait tool needs all four of them to run.

With the originals in `_source/team/`, Minh can regenerate the portraits:

1. Start the site on port 8137, as above.
2. In a second terminal, run `python _tools/save_server.py`.
3. Open http://localhost:8137/_tools/prep.html and wait for "Done".

The results are saved to `assets/team/`.

## How it fits together

| File | Job |
| --- | --- |
| `index.html`, `style.css` | Page structure, crew cards and styling |
| `hero3d.js` | Main scene: renderer, scroll and camera, hero word, flights between people |
| `team3d.js` | The particle moon and its ring |
| `portrait3d.js` | Turns a processed photo into a 3D particle portrait |
| `crew-data.js` | Everyone's details |
| `person-view.js` | Builds the profile pages and handles the `#crew/<id>` links |
| `ui.js` | Menu highlight and clock |
| `_tools/` | Portrait processing, not part of the live site |
| `_old/` | The previous version of the site |

Scroll position drives the camera in `hero3d.js`. When the link changes to `#crew/<id>`, `person-view.js` tells `hero3d.js` who to fly to. The scene then sets CSS variables on the page each frame, and `style.css` uses them to animate the text and cards in step with the 3D.
