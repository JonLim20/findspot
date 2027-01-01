# Using Findspot

<sub>What each step does, and what you can do on the map. You don't need to read this first: the same help is in the app, beside each choice. Back to the [README](../README.md).</sub>

- [The five steps](#the-five-steps)
- [Images it can read](#images-it-can-read)
- [Mosaics of a period](#mosaics-of-a-period)
- [Your own points, lines and areas](#your-own-points-lines-and-areas)
- [Bands and indices](#bands-and-indices)
- [Resample to another pixel size](#resample-to-another-pixel-size)
- [Compare on the map](#compare-on-the-map)
- [Colours of a map](#colours-of-a-map)
- [Use what a method learned elsewhere](#use-what-a-method-learned-elsewhere)
- [Check how right a map is](#check-how-right-a-map-is)
- [Your images stay with you](#your-images-stay-with-you)
- [It uses your whole computer](#it-uses-your-whole-computer)

---

## The five steps

Every option is on the screen. Beside the choices sit small questions, such as “How much cloud is too much?”. Click one to see how a specialist would decide, or hide them all with **Prompts** at the top.

1. **Place.** Search for a place, type coordinates in decimals or in degrees, minutes and seconds, draw a box, open your own image, or use an outline from a KML or shapefile. A practice image of Angkor is one click away.
2. **Image.** Choose from the full catalogue of sources, each with who made it and where it is read from. Then filter every scene by date, month and cloud, with small previews of your own area. Open one date, or combine a period into one cloud-free mosaic.
3. **Look.** Search for contrast: a view in which what you are after stands out from the ground around it. Pick a suggested view from a menu that says what each one is good for, mix your own bands, or make your own index. “What is a band?” shows your own image in four kinds of light. Point at the map to read the value of the index on screen. Step to the next or previous date with one click. Results stay with the image they were made from, and Layers offers the way back to them. Click up to four spots to compare what they reflect, and Findspot names the index that tells them apart best. Resample the image to larger or smaller pixels.
4. **Analyse.** Pick a method. The suggested start is **Highlight** with a principal component analysis (PCA), and every other method is open from the beginning. At the top you choose the raster to analyse, such as all bands, an index, a slope map or a PCA component. A diagram shows how the method works, and you choose its settings. Each result comes with the figures behind it, such as accuracy tables and band weights. Before a run, Findspot points out what a specialist would stop at in your own work, such as two dates from different seasons or examples that all lie in one corner. You decide what to do about it.
5. **Download.** Compare the result with the picture, then download it.

The thirteen methods, and how far to trust each, are in [METHODS.md](METHODS.md).

You can save a picture for a report, the result or the image itself as a GeoTIFF for QGIS or ArcGIS, the outlines of shapes and traced features, the polygons of Threshold with their areas as a shapefile, GeoJSON or KML, a list of places to check, your training examples and check points to open again later, a trained model to use on other images, and a recipe file that records how the result was made. A switch hides the exact location of sensitive sites.

Results are leads to check, not proof.

## Images it can read

**From your computer:** GeoTIFF files, including PlanetScope with 4 or 8 bands, Maxar WorldView, drone images and elevation models. Findspot works out which band is which and asks you to confirm. Large scenes open coarsely at first, and **Focus on what I see** reads a part in full detail.

**Files that Findspot saved** open again under their own name and date, whether they hold bands, a component of a PCA, an index or a map of classes. So a result of one method can be the image for another.

An image can be in any coordinate system that names itself. Findspot moves older and national systems, such as the British National Grid or Kertau in Malaysia, to match satellite images, and says so before the image opens. That is usually right to within some tens of metres. When it does not know a system, it says that instead of guessing.

**From free archives:**

| Images | Pixel | Years | Made by | Read from |
| --- | --- | --- | --- | --- |
| Sentinel-2 L2A | 10 m | 2015 to now | ESA Copernicus | [Earth Search](https://github.com/Element84/earth-search), with [Microsoft Planetary Computer](https://planetarycomputer.microsoft.com) in reserve |
| Landsat 4, 5, 8 and 9 | 30 m | 1982 to now | NASA and USGS | Planetary Computer |
| Landsat 7 | 30 m | 1999 to 2024 | NASA and USGS | Planetary Computer |
| Landsat 1 to 5 MSS | 60 m | 1972 to 2013 | NASA and USGS | Planetary Computer |
| NAIP aerial photos, United States only | 1 m or finer | 2010 to now | US Department of Agriculture | Planetary Computer |
| Sentinel-1 RTC radar | 10 m | 2014 to now | ESA Copernicus, processed by Catalyst | Planetary Computer |
| Copernicus DEM GLO-30 elevation | 30 m | One edition | ESA Copernicus, from DLR and Airbus | Planetary Computer |

## Mosaics of a period

Clouds move and the ground stays. A mosaic reads the same area on many dates, takes out cloud and shadow pixel by pixel, and combines what is left into one picture. It works with every dated source except Landsat MSS, whose scenes do not line up well enough.

- **Choose the dates.** Set a period, months, a cloud limit and how many dates to use. A chart shows cloud over your own area on every date. Click a dot, or use the list, to switch a date on or off.
- **Choose the cloud filter.** Take out cloud, thin cloud, shadow, or snow, with a margin around them. Findspot also compares dates with each other to find cloud that the satellite missed.
- **Choose how to combine.** Average (mean), middle value (median), most typical date (medoid) or newest clear date.

A mosaic works like any other picture in Look, Analyse and Download. The view **Clear dates** shows how many dates stand behind each pixel, and **Compare** can make the same mosaic for another year.

## Your own points, lines and areas

Drop files anywhere on the page, at any step, or choose them in **Place** or **Layers**. Findspot reads KML, KMZ, GeoJSON, GPX, GeoPackage and shapefiles. Drop the parts of a shapefile together, or as a zip.

- **On the map.** Each file lies over the pictures and results. Rest the pointer on a shape to see its name. The saved picture shows them too, with a key.
- **How it looks.** Click the name of a file in the list to go to it and change its look: the colour, solid, dashed or dotted lines and their width, the colour and strength of the fill, and the shape and size of points. **Labels** writes the names, or any other column of the file, beside each shape. The saved picture follows every choice, but leaves labels out when you hide the location. One click brings the usual look back.
- **As your study area.** Pick one area in a file, or all of them. Findspot looks for images there, and opens only that part of a large image of your own. The methods then leave out everything outside the outline, so the ground around it does not sway the result. A switch in each method brings the rest back. Outline has no such switch, because it only traces what you point at.
- **As examples for Teach.** Points with a class, or with names such as “water” and “forest”, can teach the map.

Files can be in any coordinate system that names itself. Findspot moves old national systems, such as Indian 1960, to match satellite images. That is usually right to within some tens of metres, and the file says so in the list when it applies.

## Bands and indices

- **Suggested views.** Natural colour, infrared, towns and roads, and ready indices for plants, water, moisture, bare soil and built-up ground. Under **More colour pictures** stand other well-known mixes for [Sentinel-2](https://gisgeography.com/sentinel-2-bands-combinations/) and [Landsat](https://www.esri.com/arcgis-blog/products/product/imagery/band-combinations-for-landsat-8), such as one that sees through haze and one for shallow water. The list holds only what your image has the bands for. A small drawing shows which band of your image goes to the red, green and blue of the picture, or which bands an index is worked out from.
- **Mix your own bands.** Show one, two or three bands. With one band or one index you also choose the colour ramp, and clip its values by a share of pixels, by exact numbers or by dragging the ends of a histogram.
- **Find another index.** Opens a list of every published index that your image can make, from the catalogue [Awesome Spectral Indices](https://github.com/awesome-spectral-indices/awesome-spectral-indices). See [Choose among the published indices](#choose-among-the-published-indices).
- **Make your own index.** Compare two bands, or type any formula, such as `CIg = NIR / green - 1`. A list of published ones can be used as they are or changed. Findspot reads the formula itself and never runs it as code. Your index then works in Highlight and Compare too, and you can keep it for later visits.
- **A component of a PCA as an index.** In Highlight, **Use component 2 on other dates** writes that component as a formula and keeps it among your own indices. It then works in Look, Highlight, Compare and Seasonal change, and measures every date in the same way. The panel says when that can mislead.

Two indices are for built-up ground: NDBI, and PISI for images without shortwave infrared, such as PlanetScope.

**Indices on hills.** A slope in shade is darker in every band at once. Dividing bands by each other cancels most of that, so an index such as NDVI shows fewer false marks from the slope itself. Indices with fixed numbers in the formula, such as EVI and SAVI, do not ([Matsushita and others 2007](https://doi.org/10.3390/s7112636), [Chen and others 2020](https://doi.org/10.3390/rs12142290)). Findspot says under every index which kind it is. We tried it on a Landsat 9 image of steep forest in Japan, taken in December. The correlation with the sunlight on each slope was 0.83 for near-infrared, 0.05 for NDVI, and 0.78 for EVI and SAVI.

### Choose among the published indices

A Sentinel-2 image can make almost 250 indices, and an 8-band PlanetScope image more than 120. **Find another index** stands under the suggested views, in Highlight, Compare and Seasonal change, beside your own formula, and in Layers. There are three ways to get from hundreds to a few.

- **Say what you are after.** Type a word such as “moisture” or “iron”, a short name such as NDRE, a band or an author. Or pick a topic: plants, water, soil, rock, towns, burnt ground, snow, cloud or radar.
- **Look at the small pictures.** Each index stands beside a picture of the ground that is on your screen now. Move the map, and the pictures follow.
- **Let two spots decide.** Click your feature on the map, and then the ordinary ground beside it. The list then puts first what gives the two the most different colours. With so many indices some come first by luck, so click a second pair and see which ones stay near the top.

Click an index to see it on the map at once. **Use this view** keeps it, and **Back to Look** brings back the view you had. The panel says what high and low scores mean, and gives its formula, the numbers in it that you can change, whether it holds on hills, and its sources. Below the formula stands a page that teaches how it works:

- **Why these bands.** What the light in them has to do with plants, water or soil. A chart shows what four kinds of common ground reflect, with the bands of this index marked.
- **How the formula works.** What each part of it does.
- **What it gives on common ground.** The score of those four kinds of ground, beside the spots that you clicked yourself. The numbers are round ones for typical places in summer.
- **Where it misleads.** What else scores high or low, and what to check.

The same page opens under **How this index works** wherever an index is in use: on Look, in Highlight and beside your own formula. Indices that no image here can make have their explanation too.

**Copy the references** gives you the paper of the index and that of the catalogue, ready to paste. The recipe file names them too.

**Bands that are read later.** Fifty indices need a band that most people never use: two more red edge bands and the narrow near-infrared band of Sentinel-2, or the heat band of Landsat. Images open without them. Findspot reads them when you open the list, or when an index that you chose needs them. A mosaic does not have them, so open a single date for these indices.

**Heat** is the temperature of the ground at the moment of the picture, as the USGS works it out for Landsat. It is read about every 100 metres on the ground. Papers put it into their formulas on different scales, and Findspot uses that of each paper.

- **Relatives.** Many indices put places in the same order as a better known one, or turn its order round. Findspot says so, because two such indices that agree are not two proofs.
- **Not tested here.** Findspot has checked that its formulas give the same numbers as those of the catalogue. Whether an index suits your ground is for you to find out.
- **What cannot be made.** Indices that need other bands stay in the list, each with the reason. Most of them need a spectrometer, which measures many narrow bands.

[INDICES.md](INDICES.md) is the whole list, with every formula and paper.

## Resample to another pixel size

Under **Look**, give the image larger or smaller pixels, for example to match a coarser satellite or to calm noise. A close-up shows your own image before and after, and follows every choice.

| Method | What it does |
| --- | --- |
| Nearest neighbour | Copies the closest pixel, so no new values appear |
| Bilinear, Cubic, Cubic B-spline, Lanczos | Blend the pixels around, from plain to sharpest or smoothest |
| Average, Median, Majority, Minimum, Maximum | Look at all the ground under each new pixel |

- **Always from the original.** However many sizes you try, Findspot starts from the image as it was opened. If it opened a large file coarsely, it goes back to the finer pixels in the file. One click undoes it.
- **Clouds stay out.** A new pixel is cloudy when at least half its ground is. Otherwise it is made from the clear part alone.
- **Radar and heights.** Radar is blended as power, not as decibels. Slope and relief are worked out again from the new heights.
- **Everything follows.** All methods, a second date for Compare, the downloads and the recipe file use the new pixels. An image can have up to 5 million of them.

**One layer at a time.** Under **Layers**, each layer has a menu **Pixels** and, once you pick a size, one for the method. This is for comparing two layers with different detail, for calming a speckled class map, or for seeing what a coarser satellite would.

- **Nothing is lost.** The layer keeps what it was made with, and the first choice in the menu puts it back. No other layer changes, and new analyses still use the pixels of the image.
- **Only methods that make sense.** Classes are never blended, so they have Nearest neighbour and Majority. The shares from Unmix have the methods that keep them adding up to one.
- **Files and checks follow.** The map file, the picture, the recipe, the shares in the key and Check accuracy use the pixels that the layer shows. The places listed from a result stay as they were found.
- An index is resampled as an index, and not band by band. A new pixel with less than half its ground in a result stays empty, so a map does not creep out of your study area.
- Shapes and outlines have no such menu, because they follow the edges of the pixels they were drawn on.

The automatic tests compare the results with [GDAL](https://gdal.org), the library behind QGIS. They agree, apart from these cases. When pixels get smaller, GDAL turns cubic into bilinear along the outer edge of the image. Where a new pixel cuts through old ones, GDAL's median and majority count those old ones in full, and Findspot counts the part. Lanczos was not compared at three times the width, where GDAL reads only some of the pixels.

## Compare on the map

- **Split screen** stands above the map at every step. Each side shows a view, a date, a result or a basemap, and you drag the line between them. The basemaps are a street map and a cloud-free satellite picture of 2020 with 10 m pixels.
- **Layers** lists your own files and everything that lies over the picture. It stands open beside the image, and **Hide** gives its room to the map until you click **Layers** in the same corner. What you read off the picture, such as the lines of the spots you click, stands under it. In a window narrower than 1240 pixels it lies over the map instead, and opens once there is something in it. Each layer takes one line. Click a name to go to that layer, see it by itself and open its settings, which closes those of the layer before. The × takes a layer off the list, and **Put it back** returns it. The eyes leave the map where it is, so use them to compare one spot in several layers, or to lay them over each other. Drag layers into another order, and fade one to see the next. The downloaded picture shows them as you stacked them.
- **Keep in Layers.** What Highlight shows is a try, and the next try takes its place. Press **Keep in Layers** on the ones you want to look at again. They stay as they are, whatever you try next. Results of the other methods go into Layers by themselves. The same button on Look keeps a view.
- **Add a layer**, at the top of Layers, puts one more thing over what is on the map, such as a single band over a picture of three: any band, view or index, a component of your PCA, a hillshade, a slope map, tree heights, field boundaries or a file of your own points, lines or areas.
- **Hillshade.** One click lays light and shade over the open image, from any side or several, to show hills, banks and hollows. The heights are [Mapterhorn](https://mapterhorn.com): 30 m satellite heights for the whole world, and finer surveys, mostly 0.5 to 10 m, where a country publishes them. Findspot reads only the part under your image, straight from the [copy on Source Cooperative](https://source.coop/mapterhorn/mapterhorn), and works out the shade in the browser. It suggests how much to raise the heights, so that a bank on a plain shows as well as a mountain.
- **Blending.** Every layer has a menu with 14 ways to join it to those below, such as Multiply, Overlay and Colour. A prompt offers what a specialist would do with the layers you have, and shows what each way does. Only the look changes, never the values.
- **Slope map.** The same heights as a map of how steep the ground is, in degrees, beside the hillshade or in its place. Banks and terraces show whichever way they run, because there is no light, and the pointer reads the steepness at any place. A menu on the layer turns one into the other. Findspot suggests from how many degrees the darkest colour begins, few on a plain and many in mountains.
- **Tree heights.** How tall the trees are, from the [Canopy Height Maps](https://registry.opendata.aws/dataforgood-fb-forestsv2/) of Meta and the World Resources Institute, which a model estimated from sharp satellite pictures of mostly 2018 to 2020. Rest the pointer on the map to read the metres. They help to tell a bank from the edge of a wood in a hillshade, to find gaps in a forest, and to see where the satellite saw only leaves. [Its makers](https://arxiv.org/abs/2603.06382) checked it against laser scans from aircraft: the heights were off by 3 m on average, and the tallest trees come out too low. The layer names its source, and **How these heights were made** there tells about the pictures, the model, the mistakes to look out for and how to cite the data. Ground without colour has no trees, or no data. Findspot reads only the part under your image, in pixels finer than those of the image where that is coarse.
- **Field boundaries.** The edges of farm fields, from the second edition of the [Global Data](https://source.coop/ftw/global-data-2e) of Fields of The World and Taylor Geospatial, for each year from 2017 to 2025. A model traced them from four Sentinel-2 pictures of each year. They help to tell a modern border from an old one, to compare the crop within one field, and to keep a method to farmland: **Use as study area** makes the analyses look inside the fields only. Rest the pointer on a field to read its size, and change the lines, the fill and the labels as you would for a file of your own. The layer names its source, and **How these fields were traced** tells about the pictures, the model, what was left out, how far it was checked and how to cite the data. Small plots and narrow strips are often joined into one, some fields are missing, and two years cannot be compared, because each was traced by itself. Of a very large image, Findspot reads one part of 25 to 40 km across at a time, and says so. The fields cannot be used as ground truth in Check accuracy, because nobody has checked them on the ground.
- **Copies.** Copy any layer and change the look of each copy by itself, for example to light one hillshade from two sides. Copy the picture too, to blend two views of it. The recipe file lists every layer with its blending and strength.
- **Pixel size.** Give any layer larger or smaller pixels, by a method you choose, while the image and all other layers keep theirs. More on this under [Resample to another pixel size](#resample-to-another-pixel-size).

## Colours of a map

Group, Teach and Compare sort the ground into classes, and you choose the colours.

- **Click a colour in the key** to change it. The map, the layers and the examples you clicked follow at once, and so do the picture, the GeoTIFF and the recipe you save.
- **Ground without a clear change** stays see-through in Compare, so that you can recognise the place between the changes. A switch in the key colours it too.
- **Ready sets** stand under “Which colours should I choose?”. One keeps every class easy to tell apart for people with colour blindness too, and Compare has three pairs of colours for drops and rises.
- Findspot says so when two of your colours look almost the same, and one click puts the usual ones back. A new run of Group or Compare takes over your colours for the classes it finds again.

## Use what a method learned elsewhere

Four methods learn something that can be saved, and used on another image or in another program. The button stands at the foot of the result, beside **Kept in Layers**, and again on the **Download** step. None of these files holds a position.

| Method | File | What is in it | Open it again in |
| --- | --- | --- | --- |
| Teach | **Trained model** (ONNX) | The random forest or support vector machine, its classes and colours, what every example pixel reflects, and the snippets it cut from the image as texture, 32 squares of 3 by 3 pixels | Teach, QGIS, Python |
| Teach | **Training table** (CSV) | The example pixels, one in each row, with class, bands and indices | R, Python, a spreadsheet |
| Group | **Groups** (ONNX) | The groups with their names and colours, joined as you joined them | Group, QGIS, Python |
| Unmix, Find material | **Spectra** (CSV) | What each material reflects in every band | Unmix, Find material, R, Python, a spreadsheet |

The examples themselves, as points on the map, are still saved in Teach with **Download these examples** (GeoJSON). Each point has its class as a name and as a whole number, which is what QGIS, ArcGIS and scripts ask for.

### In Findspot

Open the other image, and then the file, with the link in the method or by dropping it on the page. Findspot says what the file learned from, and what is different here: another satellite, season or pixel size. It refuses a file that needs bands the image does not have, or whose values are in other units.

A trained model makes the map as it is. If you add examples on the new image, it learns again from both, and you can save the result as a new model. That is worth doing: see [how well a model carries over](METHODS.md#on-another-image). **Put away** goes back to your own work.

A spectrum can also come from a field spectrometer. Write a table with the bands in the first column, such as `blue`, `red` or `nir`, and one column for each material, in the units of the image. For surface reflectance that is 0 to 1. Average the readings over the width of each satellite band first, because Findspot goes by the names of the bands and knows no wavelengths.

### In QGIS

The free plugin [Deepness](https://github.com/PUTvision/qgis-plugin-deepness) runs models in the ONNX format.

1. In Findspot, save **Image bands** of the image you want to map. This file has the bands in the order and units that the model expects.
2. Install Deepness from **Plugins, Manage and Install Plugins**. The first time, it asks to install the Python packages it needs. Open the file of image bands.
3. In the Deepness panel, choose that file as **Input layer** and **Entire layer** as **Processed area mask**. Set **Model type** to **Segmentor**, and choose the `.onnx` file under **Model file path**. The model fills in the tile size, the resolution and the other parameters. If it does not, press **Load default parameters**.
4. Press **Run**. You get one layer of areas for each class, and one called “Unreliable” for a model from Teach.

### In Python

[`run_model.py`](run_model.py) is a short script that runs a model on a file of image bands and saves the map as a GeoTIFF:

```
pip install numpy onnxruntime rasterio
python run_model.py model.onnx image-bands.tif map.tif
```

### Good to know

- Findspot tidies up single specks, leaves out cloud and stays inside your study area after a model has done its work. Other programs do none of that. Set **Tidy up single specks** to “Raw” to get the same map in both.
- A model that learned from satellite fingerprints needs all 64 of them as bands, and Findspot does not save those. Use such a model in Findspot, or teach one without them for other programs.
- A model that learned from the slope of the ground needs it in degrees as one more band, after those of the image. The components of a PCA need nothing: the model holds the amounts and works them out itself.
- Anyone who gets the model can read what your examples and its snippets reflect, though not where they are. For a very sensitive site, keep it to yourself.

## Check how right a map is

**Check accuracy**, at the bottom right, opens a small window over the map. It leads through an accuracy assessment with a confusion matrix, also called an error matrix, in five parts that you can open in any order.

1. **Map.** Choose which result to test, and say what each of its classes stands for on the ground.
2. **Ground truth.** Say what is really there, in one of four ways:
   - *Random check points.* Findspot draws points in every class, hides the map, and asks what is in each one. This is the only way that says how right the whole map is.
   - *Points you know,* clicked on the map.
   - *Areas you draw* around ground you are sure of.
   - *A file.* Points or areas from any map file with a column of classes, or a GeoTIFF with a class number in every pixel, such as ESA WorldCover.
3. **Train, test.** Split your places into some that teach a map and others that test it. Neighbours stay on the same side, because a test point beside a training point proves little. The training places go to Teach with one click.
4. **Matrix.** Overall, user’s and producer’s accuracy with their 95% margins, and warnings where the figures should not be trusted. Click a number to see its places on the map.
5. **Report.** A paragraph for your methods section, the matrix as a CSV table, and your places.

**Download the points and areas you made** as GeoJSON or KML. Both open in QGIS, the KML in Google Earth too, and Findspot opens either again with its classes and its split.

The sums follow [Olofsson and others (2014)](https://doi.org/10.1016/j.rse.2014.02.015) and [Stehman (2014)](https://doi.org/10.1080/01431161.2014.930207), and the tests repeat the worked examples of both papers. Areas and overall accuracy are weighted by how much of the map each class covers. Kappa is there for those who must report it, with the reasons why many specialists no longer do.

## Your images stay with you

Files you open are read and analysed on your own computer. They are never uploaded. When you search for satellite pictures or places, the services that answer can see which area you asked about. The same goes for the public archives behind a hillshade, a slope map, tree heights, field boundaries and satellite fingerprints, which are read only when you ask for them. For a sensitive site, open your own file and skip all of these. The basemap around it still comes from [OpenStreetMap](https://www.openstreetmap.org) or [EOX](https://cloudless.eox.at), whose servers can see which part of the world is on your screen.

## It uses your whole computer

- **Teach**, **Seasonal change** and **mosaics** share their work between all your processor cores but one, which keeps the map moving.
- **Teach** with a random forest also uses your graphics card, if your browser offers one through WebGPU. The card and the processor take pieces from the same pile until it is empty. If the card fails, the processor finishes the work.
- The result does not depend on your computer. The votes of a random forest are counted in whole numbers, so every processor and graphics card gives the same map from the same examples and settings. A support vector machine needs decimals, which graphics cards round in their own way, so only the processor works on it.

**Find by name** runs on the graphics card alone, because a processor would need minutes for each picture. Before the first run it says which card your browser offers, how much it will download and how much memory it takes, and nothing is fetched until you have ticked that you read this and accept the licence of the model. The model stays in your browser for later visits, about 390 MB, and one click in the method deletes it. Your image never leaves your computer. The model’s largest file comes from [Hugging Face](https://huggingface.co), which can see your internet address and that you fetched it, but not your image.

**Find unusual** shares its work between the processor cores too. The other methods usually take a second or two, so sharing them would gain little.

On a Windows laptop with two graphics cards, Chrome normally uses the one that saves power. To offer Findspot the faster one, open Windows **Settings > System > Display > Graphics**, add your browser, set it to **High performance**, and restart the browser.
