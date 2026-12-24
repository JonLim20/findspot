# Findspot

Browse satellite and aerial images, see what your eyes cannot, and find patterns in them. It is made for people who have never done remote sensing before, and for people who do it every day. It runs in a web browser on a laptop or desktop computer. There is nothing to install, no account and no key.

**Open it: https://jonlim20.github.io/findspot/**

## What it does

Every option is on the screen. Beside the choices sit small questions, such as “How much cloud is too much?”. Click one to see how a specialist would decide, or hide them all with **Prompts** at the top.

1. **Place.** Search for a place, type coordinates, draw a box, open your own image, or use an outline from a KML or shapefile. A practice image of Angkor is one click away.
2. **Image.** Choose from the full catalogue of sources, each with who made it and where it is read from. Then filter every scene by date, month and cloud, with small previews of your own area. Open one date, or combine a period into one cloud-free mosaic.
3. **Look.** Search for contrast: a view in which what you are after stands out from the ground around it. Pick a suggested view from a menu that says what each one is good for, mix your own bands, or make your own index. “What is a band?” shows your own image in four kinds of light. Step to the next or previous date with one click. Click up to four spots to compare what they reflect, and Findspot names the score that tells them apart best. Resample the image to larger or smaller pixels.
4. **Analyse.** Pick a method. The suggested start is **Highlight** with a principal component analysis (PCA), and every other method is open from the beginning. A diagram shows how it works, and you choose its bands and settings. Each result comes with the figures behind it, such as accuracy tables and band weights. Before a run, Findspot points out what a specialist would stop at in your own work, such as two dates from different seasons or examples that all lie in one corner. You decide what to do about it.
5. **Download.** Compare the result with the picture, then download it.

| Method | The question it answers | Technical name |
| --- | --- | --- |
| Highlight | Can I make faint features stand out? | Band indices and principal component analysis |
| Group | What kinds of ground are here? | K-means clustering |
| Find unusual | What does not fit in with its surroundings? | RX anomaly detection |
| Find material | Where is there more of this, even a little? | Matched filter and adaptive cosine estimator (ACE) |
| Unmix | How much plant, soil and water is in each pixel? | Linear spectral unmixing |
| Teach | Can I map land cover? | Random forest or support vector machine, with unreliable places marked |
| Compare | What has changed? | Index difference |
| Seasonal change | What shows for only part of the year? | Time series analysis |
| Shapes | Is anything here a regular shape? | Superpixels and region merging, with form measures |
| Outline | Where exactly is the edge of this feature? | Segment Anything, a deep learning model |
| Find alike | Where else is there something like this? | Similarity search with a deep learning model |

You can save a picture for a report, the result or the image itself as a GeoTIFF for QGIS or ArcGIS, the outlines of shapes and traced features, a list of places to check, your training examples and check points to open again later, and a recipe file that records how the result was made. A switch hides the exact location of sensitive sites.

Results are leads to check, not proof.

## Your own points, lines and areas

Drop files anywhere on the page, at any step, or choose them in **Place** or **Layers**. Findspot reads KML, KMZ, GeoJSON, GPX, GeoPackage and shapefiles. Drop the parts of a shapefile together, or as a zip.

- **On the map.** Each file lies over the pictures and results, in a colour that you choose. Rest the pointer on a shape to see its name. The saved picture shows them too, with a key.
- **As your study area.** Pick one area in a file, or all of them. Findspot looks for images there, and opens only that part of a large image of your own. The methods then leave out everything outside the outline, so the ground around it does not sway the result. A switch in each method brings the rest back. Outline has no such switch, because it only traces what you point at.
- **As examples for Teach.** Points with a class, or with names such as “water” and “forest”, can teach the map.

Files can be in any coordinate system that names itself. Findspot moves old national systems, such as Indian 1960, to match satellite images. That is usually right to within some tens of metres, and the file says so in the list when it applies.

## Start with the strongest patterns

Bands mostly repeat each other. A principal component analysis mixes them into new pictures, called components, that do not, and puts the ones that show the most differences first. Findspot recommends it as the first step, because it shows what stands out in an image before you decide what to look for.

- **One component at a time.** The strongest opens by itself, and each of the others is one click away. A line under the bars says which bands make it up.
- **The table of results.** It shows how much of the differences each component holds and how much of each band goes into it. Notes below it explain every number with examples from your own image. The recipe file keeps the whole table.
- **Pattern or grain.** A component can hold very little and still be a clear picture. In an eight-band PlanetScope image the visible bands mostly repeat each other, so the first component can hold nine tenths of the differences and the second, with what near-infrared adds, only a twentieth. Findspot therefore measures how much of each component is pattern on the ground and how much is grain, by comparing pixels two apart, and suggests looking at every one that shows more pattern than grain.
- **From there to a band mix.** Mix your own bands offers the three bands that count most in the first three components.

## Compare on the map

- **Split screen** stands above the map at every step. Each side shows a view, a date, a result or a basemap, and you drag the line between them. The basemaps are a street map and a cloud-free satellite picture of 2020 with 10 m pixels.
- **Layers** lists your own files and everything that lies over the picture. It stands open beside the image, and **Hide** gives its room to the map until you click **Layers** in the same corner. What you read off the picture, such as the lines of the spots you click, stands under it. In a window narrower than 1240 pixels it lies over the map instead, and opens once there is something in it. Click a name to see that layer by itself, or open more than one eye to lay them over each other. Drag layers into another order, and fade one to see the next. The downloaded picture shows them as you stacked them.
- **Keep in Layers.** What Highlight shows is a try, and the next try takes its place. Press **Keep in Layers** on the ones you want to look at again. They stay as they are, whatever you try next. Results of the other methods go into Layers by themselves. The same button on Look keeps a view.
- **Add a layer**, at the top of Layers, puts one more thing over what is on the map, such as a single band over a picture of three: any band, view or index, a component of your PCA, a hillshade or a slope map.
- **Hillshade.** One click lays light and shade over the open image, from any side or several, to show hills, banks and hollows. The heights are [Mapterhorn](https://mapterhorn.com): 30 m satellite heights for the whole world, and finer surveys, mostly 0.5 to 10 m, where a country publishes them. Findspot reads only the part under your image, straight from the [copy on Source Cooperative](https://source.coop/mapterhorn/mapterhorn), and works out the shade in the browser. It suggests how much to raise the heights, so that a bank on a plain shows as well as a mountain.
- **Blending.** Every layer has a menu with 14 ways to join it to those below, such as Multiply, Overlay and Colour. A prompt offers what a specialist would do with the layers you have, and shows what each way does. Only the look changes, never the values.
- **Slope map.** The same heights as a map of how steep the ground is, in degrees, beside the hillshade or in its place. Banks and terraces show whichever way they run, because there is no light, and the pointer reads the steepness at any place. A menu on the layer turns one into the other. Findspot suggests from how many degrees the darkest colour begins, few on a plain and many in mountains.
- **Copies.** Copy any layer and change the look of each copy by itself, for example to light one hillshade from two sides. Copy the picture too, to blend two views of it. The recipe file lists every layer with its blending and strength.
- **Pixel size.** Give any layer larger or smaller pixels, by a method you choose, while the image and all other layers keep theirs. More on this under [Resample to another pixel size](#resample-to-another-pixel-size).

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

### How Group weighs the bands

Group first turns the bands into patterns that do not repeat each other, and gives each the square root of its usual spread. Counted one by one, six visible bands that all say how bright a place is would outvote the infrared, and the groups would come out as steps of brightness. In our tests on a PlanetScope scene, with places labelled by eye, and on seven Sentinel-2 pictures, against ESA WorldCover, the groups then matched the kinds of ground better in six of the eight and about as well as before in the other two. Groups that share a guessed name are numbered from the darkest to the brightest, and stay within the colours of that name.

## Colours of a map

Group, Teach and Compare sort the ground into classes, and you choose the colours.

- **Click a colour in the key** to change it. The map, the layers and the examples you clicked follow at once, and so do the picture, the GeoTIFF and the recipe you save.
- **Ready sets** stand under “Which colours should I choose?”. One keeps every class easy to tell apart for people with colour blindness too, and Compare has three pairs of colours for drops and rises.
- Findspot says so when two of your colours look almost the same, and one click puts the usual ones back. A new run of Group or Compare takes over your colours for the classes it finds again.

## Bands and indices

- **Suggested views.** Natural colour, infrared, towns and roads, and ready indices for plants, water, bare soil and built-up ground. A small drawing shows which band of your image goes to the red, green and blue of the picture, or which bands an index is worked out from.
- **Mix your own bands.** Show one, two or three bands. With one band or one index you also choose the colour ramp, and clip its values by a share of pixels, by exact numbers or by dragging the ends of a histogram.
- **Make your own index.** Compare two bands, or type any formula, such as `CIg = NIR / green - 1`. A list of published ones can be used as they are or changed. Findspot reads the formula itself and never runs it as code. Your index then works in Highlight and Compare too, and you can keep it for later visits.

Two indices are for built-up ground: NDBI, and PISI for images without shortwave infrared, such as PlanetScope.

**Indices on hills.** A slope in shade is darker in every band at once. Dividing bands by each other cancels most of that, so an index such as NDVI shows fewer false marks from the slope itself. Indices with fixed numbers in the formula, such as EVI and SAVI, do not ([Matsushita and others 2007](https://doi.org/10.3390/s7112636), [Chen and others 2020](https://doi.org/10.3390/rs12142290)). Findspot says under every index which kind it is. We tried it on a Landsat 9 image of steep forest in Japan, taken in December. The correlation with the sunlight on each slope was 0.83 for near-infrared, 0.05 for NDVI, and 0.78 for EVI and SAVI.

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

## Mosaics of a period

Clouds move and the ground stays. A mosaic reads the same area on many dates, takes out cloud and shadow pixel by pixel, and combines what is left into one picture. It works with every dated source except Landsat MSS, whose scenes do not line up well enough.

- **Choose the dates.** Set a period, months, a cloud limit and how many dates to use. A chart shows cloud over your own area on every date. Click a dot, or use the list, to switch a date on or off.
- **Choose the cloud filter.** Take out cloud, thin cloud, shadow, or snow, with a margin around them. Findspot also compares dates with each other to find cloud that the satellite missed.
- **Choose how to combine.** Average (mean), middle value (median), most typical date (medoid) or newest clear date.

A mosaic works like any other picture in Look, Analyse and Download. The view **Clear dates** shows how many dates stand behind each pixel, and **Compare** can make the same mosaic for another year.

## Find unusual, and what it brings up

You need not know what you are looking for. Findspot goes to every place in the image, compares its mix of bands with the ground around it, and lists the ten places that fit in least, each with what sets it apart. This is the RX detector of [Reed and Yu (1990)](https://doi.org/10.1109/29.60107), run at four sizes at once, or at the size you give. It can also compare every pixel with the whole image, which finds large patches of rare ground instead.

- **What came up.** We looked through the strongest places by eye in one PlanetScope and three Sentinel-2 images. Nearly all were real things that stood alone: single trees, lone buildings, pale patches, and clearings in forest. Very few would interest an archaeologist, so expect to go through a list and rule most of it out.
- **What it misses.** We also hid patches of other ground, 1 to 9 pixels wide and half see-through, in three of the images. They had been cut from elsewhere in the same image, so many were as ordinary as their new surroundings. Few of them reached the highest hundredth of the scores. Giving the right size found the most, and trying every size found about three quarters of that. Compared with the whole image, almost none were found.
- **The ring matters.** Compared with a ring of only 2 pixels, the grain of the picture came out on top. Findspot uses 12 pixels, and you can change it.

## Find material, and how far to trust it

Click a few places where a material lies, such as slag, white clay or reeds. Findspot works out which weighted mix of bands sets it apart from the usual ground of the image, and scores every pixel. A chart shows what your clicks reflect beside the usual ground, so that you can see whether there is anything to go by, and which click was a slip.

- **How much of it** is a matched filter. The score is roughly the share of the pixel that the material fills.
- **How closely it matches** is the adaptive cosine estimator (ACE). It looks at the kind of difference and not at its size, for traces and for uneven light.

We tried both on six Sentinel-2 images against the [ESA WorldCover](https://esa-worldcover.org) map of 2021, with five clicks at random in one of its classes, 38 cases in all. The score is how often a pixel of that class came out above a pixel of another, where 50% is chance. The spectral angle and the plain distance are there because other programs offer them.

| Way to score | Right one higher |
| --- | --- |
| Matched filter | 90% |
| ACE | 89% |
| Distance, with each band on the same scale | 84% |
| Spectral angle | 83% |

With a material mixed into ordinary ground, the matched filter was right 76% of the time when a quarter of the pixel was material, and 90% when half was. ACE reached 78% and 94%.

A high score says that a place reflects light as your clicks do. Something else can do the same.

## Unmix, and how far to trust it

A pixel is often wider than what lies in it, so it blends plants, soil and water into one colour. Unmix finds the purest kinds of ground in the image and works out how much of each it takes to make every pixel. You can also use your examples in Teach as the pure materials. The map shows all of them blended, one alone, or what is left unexplained, which is where something else lies. The GeoTIFF holds the share of every material as a band.

The purest patches are found with N-FINDR ([Winter 1999](https://doi.org/10.1117/12.366289)). The shares cannot be negative and add up to 100%.

We compared the share of green plants in 10 m pixels of Sentinel-2 with what aerial photos of 1 m or finer show in the same places, with four materials.

| Place | Off by, on average |
| --- | --- |
| Tulare, California | 11 to 13 points |
| Imperial Valley, California | 17 to 18 points |
| Santa Fe, New Mexico | 6 to 8 points |

The two figures are for five and for ten bands. Plant health (NDVI) showed where there is more and where there is less just as well. What unmixing adds is a percentage, and an answer for soil and other ground as well. Shade counts as dark ground or water, so forests seem to hold more of those than they do.

## Seasonal change, and how far to trust it

Marks in crops may show for a few weeks in a dry summer and then be gone. Seasonal change reads the same place on many dates, follows one score such as plant health at every pixel, and picks out the places that stood out from the ground beside them for a while. Click any place to see its whole season as a curve, and click the ground beside it to compare the two. Where such a map is mostly speckle, Findspot says so.

- **Where the dates come from.** Sentinel-2, Landsat or Sentinel-1, found for you, or several images of your own. PlanetScope suits it well, because it comes by almost every day. Pick its UDM2 masks together with the images, and cloud and haze are left out.
- **What to look for.** Narrow marks, up to a width that you set, or places of any size, such as floods and burnt ground. You also say on how many clear dates in a row a mark must show.
- **What you see.** Marks that were higher, lower or either, and when. How much each place changed, and when it was at its highest and lowest. Every single date, with the picture of that day beside it.
- **What you can save.** The map, every date as one band of a GeoTIFF, and the curves as a table.

On each date a pixel is compared with the middle value of the ground around it. What it always has over its surroundings is taken off, and the rest is divided by its ordinary scatter. A run of dates is as strong as its weakest date, so one odd date counts for nothing.

We tried it on the buried Roman town of Venta Icenorum in Norfolk, with 34 Sentinel-2 dates from March to October 2018, a very dry year. The street grid shows in the map of places that were lower for a while. Of the pixels on known streets, 56% were among the strongest 5% of that map. The highest and the middle value of the year did not show the streets. Some single dates around 3 July do, once you know to look there.

It has limits. Field edges, tracks and mown strips come and go too, and they light up as well. A long cloudy spell can hide a mark completely. When we hid faint marks one pixel wide in real Sentinel-2 dates for a month, many of them were missed. It has not been tried on a series of real PlanetScope images yet, only on made-up ones.

## Teach, and which way to learn

You name classes and click a few examples of each, and Findspot maps the rest. It can learn in two ways, and you can run both on the same examples and lay one map beside the other.

- **Random forest.** Many small decision trees vote. It has hardly any settings, and learns from every example.
- **Support vector machine.** It finds the border with the widest gap between every two classes, with a radial (RBF) kernel. It tests 16 pairs of its two settings, C and gamma, on held-back examples, or you set them yourself. It learns from at most 1,500 examples.

We tried both on six Sentinel-2 images of 8 by 8 km from 2021. The examples were drawn at random from the [ESA WorldCover](https://esa-worldcover.org) map of that year, ten times for each figure, and the score is how often Findspot then agreed with that map on other places, with every class counting the same. WorldCover has mistakes of its own, so these figures compare the two ways and do not say how good your map will be.

| Area | Forest, 8 examples a class | Support vector machine | Forest, 20 examples a class | Support vector machine |
| --- | --- | --- | --- | --- |
| Stonehenge, England | 83% | 87% | 88% | 90% |
| Khabur valley, Syria | 85% | 88% | 90% | 93% |
| Angkor, Cambodia | 80% | 81% | 83% | 85% |
| Po plain, Italy | 71% | 74% | 78% | 82% |
| Cahokia, Illinois | 72% | 71% | 77% | 79% |
| Saqqara, Egypt | 70% | 70% | 72% | 72% |

Findspot tests each map on examples that had no part in making it, nor in choosing the settings. On average that score was within 2 points of the figures above.

## Outline, and how far to trust it

Drag a box around something you can see, such as a moat, a mound or a field, and a vision model traces its edge. Click ground it missed to add it, and ground it should leave out to take it away. Each outline has a name, an area and measurements, and all of them can be saved for QGIS or ArcGIS.

The model is [MobileSAM](https://github.com/ChaoningZhang/MobileSAM), a small version of Segment Anything. It runs in the browser on your own computer, so your image never leaves it. The first use downloads about 25 MB. It uses the graphics card where the browser allows it. Without one, on the ordinary processor we tested, it took about 5 seconds to look at a new part of the picture and under half a second for each correction.

We scored it on 12 features whose outlines are in OpenStreetMap, 10 of them archaeological, on Sentinel-2 and NAIP images. The score is the ground shared by the traced and the mapped outline, as a share of all the ground that either covers. The boxes and clicks were simulated: each box was up to a fifth too wide on every side, and each correction was placed in the middle of the largest mistake.

| Input | Average score |
| --- | --- |
| One click, and the middle one of three sizes | 0.52 |
| A loose box | 0.76 |
| A loose box and one correction | 0.79 |
| A loose box and two corrections | 0.85 |
| A loose box and four corrections | 0.87 |

Two more sites are not in these averages. Serpent Mound, a long and thin earthwork, failed with scores of 0.33 at most. West Baray filled its picture, so no loose box fitted around it. None of the measures of certainty that we tried could tell good outlines from bad ones, so Findspot does not show one. Go round each edge by eye.

## Find alike, and how far to trust it

Draw a box around something you know, such as a mound, a tomb or a pond. A vision model describes how every part of the image looks, and Findspot lists the places that look most like yours. Say Yes or No to each, and it looks again with what it has learned.

Two map files come out of it, as GeoJSON for QGIS and ArcGIS and as KML for Google Earth. **Sample areas** holds the boxes you drew and the places you answered, with the classes “Like the example” and “Not like it”. **Places found** holds every place on the list with its likeness and your answer. Its squares are as large as your example. They show where to look, and are not outlines of what is there.

The model is the vision half of [TIPS](https://github.com/google-deepmind/tips) by Google DeepMind, in its smallest version. It learned from ordinary photos and was not trained on satellite images. It runs in the browser on your own computer, so your image never leaves it. The first use downloads about 26 MB. On four processor cores without a graphics card, each part of the image took about 1.4 seconds, and most searches had 9 to 66 parts.

We scored it on known sites in six areas, using their positions in OpenStreetMap. Each search started from one example. Its box was drawn by a program to be as careless as a hand: up to 30% too large and up to 10% off its mark. The last column adds a Yes or No for every place, given by the same map, in rounds of six.

| Area and image | Known sites | Right among the first 6 | Right among the first 24 | The same, with answers |
| --- | --- | --- | --- | --- |
| Mounds at Moundville, Alabama, NAIP | 16 | 4.1 | 8.8 | 11.4 |
| Tells and villages, Khabur valley, Syria, Sentinel-2 | 32 | 2.8 | 11.3 | 12.1 |
| Kofun tombs at Furuichi, Japan, Sentinel-2 | 13 | 2.0 | 5.2 | 7.7 |
| Pyramids, Saqqara to Dahshur, Egypt, Sentinel-2 | 34 | 1.7 | 3.8 | 5.4 |
| Kofun tombs at Mozu, Japan, Sentinel-2 | 7 | 1.6 | 3.3 | 3.1 |
| Low mounds at Cahokia, Illinois, NAIP | 13 | 0.9 | 1.5 | 1.7 |

At Cahokia the mounds can hardly be seen in the picture, and the search all but failed. That is the rule to remember: what you can hardly see, it can hardly see either. A site that is missing from OpenStreetMap counted as wrong here, so in the Khabur valley the true figure is likely to be higher. The likeness only ranks places within one search. It is not a chance of being right.

## Your images stay with you

Files you open are read and analysed on your own computer. They are never uploaded. When you search for satellite pictures or places, the services that answer can see which area you asked about. For a sensitive site, open your own file and skip the search. The basemap around it still comes from [OpenStreetMap](https://www.openstreetmap.org) or [EOX](https://cloudless.eox.at), whose servers can see which part of the world is on your screen.

## It uses your whole computer

- **Teach**, **Seasonal change** and **mosaics** share their work between all your processor cores but one, which keeps the map moving.
- **Teach** with a random forest also uses your graphics card, if your browser offers one through WebGPU. The card and the processor take pieces from the same pile until it is empty. If the card fails, the processor finishes the work.
- The result does not depend on your computer. The votes of a random forest are counted in whole numbers, so every processor and graphics card gives the same map from the same examples and settings. A support vector machine needs decimals, which graphics cards round in their own way, so only the processor works on it.

**Find unusual** shares its work between the processor cores too. The other methods usually take a second or two, so sharing them would gain little.

On a Windows laptop with two graphics cards, Chrome normally uses the one that saves power. To offer Findspot the faster one, open Windows **Settings > System > Display > Graphics**, add your browser, set it to **High performance**, and restart the browser.

## Images it can read

**From your computer:** GeoTIFF files, including PlanetScope with 4 or 8 bands, Maxar WorldView, drone images and elevation models. Findspot works out which band is which and asks you to confirm. Large scenes open coarsely at first, and **Focus on what I see** reads a part in full detail.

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

## Run it on your own computer

You need [Node.js](https://nodejs.org) 22 or later.

```sh
npm install
npm run dev
```

| Command | What it does |
| --- | --- |
| `npm test` | Checks the calculations |
| `npm run build` | Builds the site into `dist` |
| `npm run test:browser` | Walks through the built site in Chrome |
| `npm run test:browser -- live` | Does the same with the real satellite archives |

Every push to `main` is tested, built and published to GitHub Pages by `.github/workflows/pages.yml`.

## How the code is laid out

| Folder | Contents |
| --- | --- |
| `src/core` | The methods and image reading, with no page code. This part is meant to be reused in other tools |
| `src/sources` | Satellite archives, images and map files from the computer, and place search |
| `src/worker` | Runs the slow methods in the background, on all processor cores and the graphics card |
| `src/ui` | The five steps, the map and the downloads |
| `public/practice` | The practice images |
| `public/models` | The models behind Outline and Find alike, each with its licence and where it came from |

## Credits

- Practice images: contains modified Copernicus Sentinel data 2020 and 2026, read from the [Sentinel-2 Cloud-Optimized GeoTIFFs](https://registry.opendata.aws/sentinel-2-l2a-cogs/) on AWS.
- Map: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors.
- Satellite basemap: [EOxCloudless](https://cloudless.eox.at) by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2020). It is free for **non-commercial** use under CC BY-NC-SA 4.0. Replace it before any commercial use.
- Heights behind the hillshade and the slope map: [Mapterhorn](https://mapterhorn.com/attribution), which joins the Copernicus DEM (© DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under Copernicus by the European Union and ESA) with open national surveys, read from [Source Cooperative](https://source.coop/mapterhorn/mapterhorn).
- Place search: [Nominatim](https://nominatim.org), with [Photon](https://photon.komoot.io) in reserve. Both use OpenStreetMap data.
- Built with [MapLibre GL JS](https://maplibre.org), [geotiff.js](https://geotiffjs.github.io), [Proj4js](http://proj4js.org), [PMTiles](https://github.com/protomaps/PMTiles), [Preact](https://preactjs.com), [ONNX Runtime Web](https://onnxruntime.ai), [toGeoJSON](https://github.com/placemark/togeojson), [shpjs](https://github.com/calvinmetcalf/shapefile-js), [sql.js](https://sql.js.org), [fflate](https://github.com/101arrowz/fflate) and the [Figtree](https://github.com/erikdkennedy/figtree) typeface.
- Colour ramps: Viridis, Magma and Cividis from [Matplotlib](https://matplotlib.org) (CC0), Batlow and Vik from the [Scientific colour maps](https://www.fabiocrameri.ch/colourmaps/) by Fabio Crameri (MIT), and Turbo from [Google](https://research.google/blog/turbo-an-improved-rainbow-colormap-for-visualization/) (Apache 2.0).
- Colours for change: two of the three sets are from [ColorBrewer](https://colorbrewer2.org) by Cynthia Brewer, Mark Harrower and Pennsylvania State University (Apache 2.0).
- Outline uses [MobileSAM](https://github.com/ChaoningZhang/MobileSAM) by Zhang and others (2023), which builds on [Segment Anything](https://github.com/facebookresearch/segment-anything) by Meta AI. Both are under the Apache 2.0 licence. The converted files come from [Acly/MobileSAM](https://huggingface.co/Acly/MobileSAM).
- Find alike uses [TIPS](https://github.com/google-deepmind/tips) by Maninis and others (2025) at Google DeepMind. The weights are under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and were converted for Findspot, as `public/models/tips-s14/README.md` explains.

The published research stands under the description of every technique in the app, with links. **Help** lists all of it.

## Licence

The code is under the [MIT licence](LICENSE). The images, services and models above keep their own terms.
