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
7. Pick a primary cluster.
8. Iterate through remaining clusters by distance i.e. primary cluster > next closest cluster > next closest cluster > until all clusters are assigned an index number.
9. Give the primary cluster a solid colour background using the most common colour from the pixels within primary cluster area. Place a h1 element over the centre point of the cluster.
10. Go to the next cluster in the cluster index. If the cluster's index number is odd apply a WebGL shader that emulates jpg compression/pixellation. The greater the distance from the current cluster to the primary cluster, the higher the 'resolution' of the shader will be (the min and max of the 'resolution' setting will be configurable). If the cluster's index number is even, there is a 50% chance it wil apply the pixellation shader or the solid colour treatment but with a p element (there will be a maximum of 2 p element treatments and once this max is hit all cluster treatments will be the pixellation filter except for the terminal cluster area).
11. Repeat this until the terminal cluster which will receive no treatment and wil display the original pixel's of the ogImg.