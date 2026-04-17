# Plan for Poster Generator

## This is a plan for a poster generator tool made entirely with browser technologies.

### Technologies
- HTML
- CSS
- Javascript (vanilla)
- skmeans
- Native web APIs (Image, Canvas)
- WebGL (if necessary for pixel stretching effect but if not ignore this)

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
7. Iterate thru each cluster and apply one of three treatments (50% chance for both). Treatment A will be the scaling of the cluster area by a modifiable scalar (default is 2x, but this can be modified via an HTML input slider). Treatment B will be the duplication and placement of duplicates in the vertical plane (default duplication and placement amount will be 8 and can be modified by an input slider). Treatment C will be pixel stretch effect–the outer pixels of the cluster area will be extended by x-amount of pixels (range will be modifiable by an input slider range will 100 - 10000).

### Optimisations
- Ensure pixel sampling and any other operation that is able, to be cached per image so that regeneration of an image's poster is quick.