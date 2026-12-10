This is a collection of webpages created for teaching science. The homepage groups
the activities into micro:bit simulations, virtual practicals, escape rooms,
other simulations and teaching tools.

The self-contained activities live in `microbit-simulations/`, `practicals/`
and `escape-rooms/`. Some activities remain at the repository root because they
share assets with other pages. The original URLs for moved activities are kept
as redirects, so existing links continue to work.

The homepage is built automatically by Jekyll. HTML pages added to
`microbit-simulations/`, `practicals/`, `escape-rooms/`, `simulations/` or
`tools/` appear in the matching category; other new pages appear under Other
pages. Pages with Jekyll front
matter can set `category` to `microbit`, `practicals`, `escape-rooms`,
`simulations`, `tools` or `other`, and can also set `title`, `description` and
`tag`. Pages without front matter use their filename as a title. Optional
overrides for existing pages are in `_data/resources.yml`. To keep a page off
the homepage, set `navigation_exclude: true` in its front matter or add its
path to `_data/resource_exclusions.yml`.

The GCSE quiz builder is based on a spreadsheet shared via IOP Cymru. The past
paper viewer is still being completed.

After adding, removing, or reorganising files in `Past Papers`, run
`python3 generate_config.py` from the repository to rebuild `folder_config.js`.
Commit the regenerated file with the paper changes so the viewer's menus and
links are updated on the site.
