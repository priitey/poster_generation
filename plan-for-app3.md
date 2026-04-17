# Plan for Poster Generator

## This is a plan for a poster generator tool made entirely with browser technologies.

### Technologies
- HTML
- CSS
- Javascript (vanilla)
- skmeans
- Native web APIs (Image, Canvas)
- WebGL 

### Layout
| Controls | Preview | Output |
|----------|---------|--------|
|elements that control properties and parameters of the tool go here|a cropped render of the cropped (2:3) image goes here|the processed and edited output i.e. the poster goes here|

### Order of Operations
1. User uploads image.
2. User adjusts settings (to be implemented later, ignore for now).
3. Create an Image (WebAPI) i.e. img#ogImg.
4. Impose the ogImg onto the canvas#ctx-o.
5. Get pixel data from this imposition, convert the 1D array of pixes to a 2D array.
6. Get clusters from the imposed image via skmeans.
7. Make each cluster clickable and draggable and leave a trace so that the user can draw with each cluster. If a cluster is clicked it is brought to the top.
8. Ensure that a Show/Hide Guides element toggle, toggles the outlines of each cluster area. Each cluster area will have it's own unique colour.

### Optimisations
- Ensure pixel sampling and any other operation that is able, to be cached per image so that regeneration of an image's poster is quick.
- Ensure loading UI tracks and represents every step of poster generation.