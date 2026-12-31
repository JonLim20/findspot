# The methods, and how far to trust them

<sub>What each method answers, how it works, how we tested it, and where it goes wrong. Back to the [README](../README.md).</sub>

- [The thirteen methods](#the-thirteen-methods)
- [Choosing the raster to analyse](#choosing-the-raster-to-analyse)
- [Highlight: start with the strongest patterns](#highlight-start-with-the-strongest-patterns)
- [Threshold, and how far to trust it](#threshold-and-how-far-to-trust-it)
- [Group, and how it weighs the bands](#group-and-how-it-weighs-the-bands)
- [Find unusual, and what it brings up](#find-unusual-and-what-it-brings-up)
- [Find material, and how far to trust it](#find-material-and-how-far-to-trust-it)
- [Unmix, and how far to trust it](#unmix-and-how-far-to-trust-it)
- [Teach, and which way to learn](#teach-and-which-way-to-learn)
- [Seasonal change, and how far to trust it](#seasonal-change-and-how-far-to-trust-it)
- [Outline, and how far to trust it](#outline-and-how-far-to-trust-it)
- [Find alike, and how far to trust it](#find-alike-and-how-far-to-trust-it)
- [Find by name, and how far to trust it](#find-by-name-and-how-far-to-trust-it)
- [Published sources](#published-sources)

---

## The thirteen methods

| Method | The question it answers | Technical name | Published sources |
| --- | --- | --- | --- |
| Highlight | Can I make faint features stand out? | Band indices and principal component analysis | [Jolliffe and Cadima 2016](https://doi.org/10.1098/rsta.2015.0202); [Agapiou et al. 2013](https://doi.org/10.3390/rs5126560); [Lasaponara and Masini 2007](https://doi.org/10.1016/j.jas.2006.04.014) |
| Threshold | How much of the area has values like these? | Thresholding, or density slicing, into polygons | [Otsu 1979](https://doi.org/10.1109/TSMC.1979.4310076); [Fisher 1958](https://doi.org/10.2307/2281952); [Ji et al. 2009](https://doi.org/10.14358/PERS.75.11.1307) |
| Group | What kinds of ground are here? | K-means clustering | [Lloyd 1982](https://doi.org/10.1109/TIT.1982.1056489); [Jain 2010](https://doi.org/10.1016/j.patrec.2009.09.011) |
| Find unusual | What does not fit in with its surroundings? | RX anomaly detection | [Reed and Yu 1990](https://doi.org/10.1109/29.60107); [Matteoli et al. 2010](https://doi.org/10.1109/MAES.2010.5546306); [Tilton et al. 2012](https://ntrs.nasa.gov/citations/20120011782) |
| Find material | Where is there more of this, even a little? | Matched filter and adaptive cosine estimator (ACE) | [Manolakis et al. 2003](https://archive.ll.mit.edu/publications/journal/pdf/vol14_no1/14_1hyperspectralprocessing.pdf); [Kraut et al. 2001](https://doi.org/10.1109/78.890324); [Sivitskis et al. 2019](https://doi.org/10.3390/rs11243014) |
| Unmix | How much plant, soil and water is in each pixel? | Linear spectral unmixing | [Keshava and Mustard 2002](https://doi.org/10.1109/79.974727); [Winter 1999](https://doi.org/10.1117/12.366289); [Heinz and Chang 2001](https://doi.org/10.1109/36.911111); [Small and Sousa 2022](https://doi.org/10.3390/rs14225748) |
| Teach | Can I map land cover? | Random forest or support vector machine, with unreliable places marked | [Breiman 2001](https://doi.org/10.1023/A:1010933404324); [Cortes and Vapnik 1995](https://doi.org/10.1007/BF00994018); [Belgiu and Drăguţ 2016](https://doi.org/10.1016/j.isprsjprs.2016.01.011); [Orengo et al. 2020](https://doi.org/10.1073/pnas.2005583117); [Rolf et al. 2021](https://doi.org/10.1038/s41467-021-24638-z); [Brown et al. 2025](https://arxiv.org/abs/2507.22291) |
| Compare | What has changed? | Index difference | [Singh 1989](https://doi.org/10.1080/01431168908903939); [Casana and Laugier 2017](https://doi.org/10.1371/journal.pone.0188589) |
| Seasonal change | What shows for only part of the year? | Time series analysis | [Agapiou et al. 2013](https://doi.org/10.1016/j.jas.2012.10.036); [Abate et al. 2020](https://doi.org/10.3390/rs12081309); [Agapiou et al. 2023](https://doi.org/10.3390/rs15020464) |
| Shapes | Is anything here a regular shape? | Superpixels and region merging, with form measures | [Achanta and Süsstrunk 2017](https://openaccess.thecvf.com/content_cvpr_2017/html/Achanta_Superpixels_and_Polygons_CVPR_2017_paper.html); [Beaulieu and Goldberg 1989](https://doi.org/10.1109/34.16711); [Trier et al. 2009](https://doi.org/10.1002/arp.339); [Zingman et al. 2016](https://scholarlypublications.universiteitleiden.nl/handle/1887/3156937) |
| Outline | Where exactly is the edge of this feature? | Segment Anything, a deep learning model | [Kirillov et al. 2023](https://openaccess.thecvf.com/content/ICCV2023/html/Kirillov_Segment_Anything_ICCV_2023_paper.html); [Zhang et al. 2023](https://arxiv.org/abs/2306.14289); [Osco et al. 2023](https://doi.org/10.1016/j.jag.2023.103540) |
| Find alike | Where else is there something like this? | Similarity search with a deep learning model | [Maninis et al. 2025](https://arxiv.org/abs/2410.16512); [Guo et al. 2025](https://doi.org/10.1109/JSTARS.2025.3619423) |
| Find by name | Can it find every one if I say what to look for? | Segment Anything 3, a deep learning model | [Carion et al. 2026](https://arxiv.org/abs/2511.16719); [Dabaja and Celik 2026](https://arxiv.org/abs/2607.09583) |

Results are leads to check, not proof. The published research behind each method stands under its description in the app, with links. The [full references](#published-sources) are at the end of this page, and **Help** in the app lists them too.

## Choosing the raster to analyse

Every method begins with **Raster to analyse**, which says what it works on. A raster is a picture made of pixels that each hold a number: a band, an index such as NDVI, a slope map, or a layer that Findspot made.

| Method | What it can work on |
| --- | --- |
| Threshold | One raster: an index, a single band, the slope of the ground, tree heights, or a result with a value at every pixel, such as a PCA component |
| Group, Shapes, Find unusual | All bands, which is the usual choice, or one raster |
| Outline, Find alike, Find by name | One picture: a view of the image, an index, or a layer. The map changes with it, because the model gets what you see |
| Highlight, Find material, Unmix, Teach | All bands together. The method says why. Teach and Shapes can take PCA components and the slope as well |
| Compare, Seasonal change | More than one date, and one index that you choose |

With one raster, Group sorts its values alone and numbers the groups from the lowest to the highest. Find unusual then looks for places much higher or lower than the ground around them. **Another image** leads back to the Image step, where you can open another date, another satellite or a file of your own.

## Running a method on something Findspot made

A component, an index or a slope map can be more use to a method than the picture you began with. How that works depends on what the method reads.

**Outline, Find alike and Find by name look at a picture.** They read the map as you see it: the view, with every layer that is switched on over it, blended as on the screen. Outlines, marks and your own files are left out. The panel says what the model reads before each run, and the result and the recipe keep it. So you can trace a moat on a PCA component, or a hillfort on a slope map.

We scored Outline on 29 known places, with one loose box each. The figures are the overlap with the mapped outline.

| What the model read | All 29 | 9 hillforts | 9 mounds, tells and pyramids | 11 moats, ponds and other flat places |
| --- | --- | --- | --- | --- |
| Natural colour | 73% | 69% | 62% | 86% |
| PCA component 2 | 73% | 71% | 63% | 84% |
| First three components in colour | 75% | 72% | 65% | 86% |
| Plant health (NDVI) | 75% | 70% | 70% | 83% |
| Slope map laid over natural colour (Multiply) | 78% | 77% | 71% | 84% |
| Slope map by itself | 76% | 83% | 70% | 74% |

After two corrections by click, all of them reached 82 to 84%. So the picture matters most for the first try. In Find alike, a slope map from fine heights found 15 of the 21 mounds of Moundville in the first 24 places, and natural colour 7 or 8. With heights 30 m apart it brought nothing.

**Teach and Shapes read the bands, and can take more.** Two switches at the top of the method add all the components of a PCA, and the slope of the ground. See [Teach](#with-pca-components-or-the-slope) and [Shapes](#shapes-with-pca-components-or-the-slope).

**A component also works on other dates.** One button under the bars of a PCA writes the component as a formula, such as `14 * NIR + 3.02 * SWIR1 - 9.34 * blue - 3.417`, and puts it among your own views. Look, Highlight, Compare and Seasonal change then measure every date in the same way. Running PCA again on the other date would give new amounts, so its component 2 may show something else. The formula suits the satellite, the ground and the season that it comes from. It is a sum and not a ratio, so haze and shade count too.

**Where a PCA changes nothing.** Group already works with components inside. Find unusual and Find material take out what the bands repeat, so all the components give the very same map as the bands. The first three alone lose something: Find unusual found 27 of 100 hidden patches with them, and 34 with all the bands. Unmix gives the same shares from components as from bands. Indices spoil it, because they do not mix evenly: two of them put the shares wrong by 6 points on average, on mixtures that we had made ourselves.

**Files that Findspot saved** open again as what they are. A component comes back under its name and with its date, and not as a map of heights. A map of classes comes with a warning that its numbers are labels.

## Highlight: start with the strongest patterns

Bands mostly repeat each other. A principal component analysis mixes them into new pictures, called components, that do not, and puts the ones that show the most differences first. Findspot recommends it as the first step, because it shows what stands out in an image before you decide what to look for.

- **One component at a time.** The strongest opens by itself, and each of the others is one click away. A line under the bars says which bands make it up.
- **The table of results.** It shows how much of the differences each component holds and how much of each band goes into it. Notes below it explain every number with examples from your own image. The recipe file keeps the whole table.
- **Pattern or grain.** A component can hold very little and still be a clear picture. In an eight-band PlanetScope image the visible bands mostly repeat each other, so the first component can hold nine tenths of the differences and the second, with what near-infrared adds, only a twentieth. Findspot therefore measures how much of each component is pattern on the ground and how much is grain, by comparing pixels two apart, and suggests looking at every one that shows more pattern than grain.
- **From there to a band mix.** Mix your own bands offers the three bands that count most in the first three components.

## Threshold, and how far to trust it

Threshold cuts one raster into ranges of values, two to eight of them. Every pixel gets the range that its value falls in, pixels of one range that share a side become one polygon, and every polygon is counted and measured. In ArcGIS Pro the same takes three tools: Reclassify, Raster to Polygon and Calculate Geometry Attributes.

- **Where the limits go.** Natural breaks lets the values decide: it finds the limits that leave the least variation inside the ranges (Fisher's exact method, known in mapping as Jenks). With two ranges that is Otsu's threshold. Equal steps, equal areas and steps from the average are there too, and published limits for open water, plants and slopes. You can also drag the limits on the chart or type them. The map and the areas follow at once.
- **What is in the files.** One polygon for each patch, with its range, name, average value, area in square metres and hectares, perimeter, number of pixels, and whether the edge of the image cuts it. Positions are longitude and latitude. The shapefile is for ArcGIS Pro and QGIS, GeoJSON for QGIS and scripts, KML for Google Earth, and a table in CSV holds one line for each range.
- **Areas are pixels counted.** An area is the number of pixels times the size of one, and the holes in a polygon are left out. A pixel on an edge goes wholly to one side. If the true edge lies half a pixel further out, a round patch of 500 pixels is wrong by about 8%, and one of 20 pixels by about 40%.
- **Counts are the weakest number.** One pixel can join two patches or split one. Say which smallest patch you kept.
- **It goes by one number alone.** Shadow can have the value of water, and a green crop the value of a tree.

We tried both kinds of limit for open water on Sentinel-2 images of 2021, 6 by 6 km each, against the water in the [ESA WorldCover](https://esa-worldcover.org) map of that year. The figures are the overlap: the ground that both call water, as a share of the ground that either does.

| Place | Water in the map | NDWI above 0 | Natural breaks, two ranges | The best limit there is |
| --- | --- | --- | --- | --- |
| Angkor, West Baray | 18.6% | 85% | 85% | 89%, at 0.26 |
| Mississippi near Cahokia | 11.7% | 76% | 25% | 76%, at 0.02 |
| Nile at Saqqara | 7.1% | 81% | 14% | 82%, at −0.03 |
| Hickling Broad, Norfolk | 4.7% | 76% | 75% | 77%, at −0.06 |
| Black Warrior River at Moundville | 3.1% | 81% | 64% | 81%, at 0.01 |
| Po plain, Italy | 2.0% | 58% | 5% | 60%, at −0.10 |

So Findspot begins with 0 for this index, and with natural breaks for everything else. Where water covers little of an area, natural breaks tend to part one kind of land from another. WorldCover is made from the same satellite and has mistakes of its own, so this is a check and no proof. At Stonehenge and Maiden Castle, where the map has next to no water, both ways still marked some.

NDVI did not find trees. At the same places and those two, the best limit there is matched the trees of the map by only 3 to 56%, because crops are as green as trees. A threshold on NDVI says how green the ground is, and not what grows on it. For trees, use the tree heights in Layers, or Teach.

## Group, and how it weighs the bands

Group first turns the bands into patterns that do not repeat each other, and gives each the square root of its usual spread. Counted one by one, six visible bands that all say how bright a place is would outvote the infrared, and the groups would come out as steps of brightness. In our tests on a PlanetScope scene, with places labelled by eye, and on seven Sentinel-2 pictures, against ESA WorldCover, the groups then matched the kinds of ground better in six of the eight and about as well as before in the other two. Groups that share a guessed name are numbered from the darkest to the brightest, and stay within the colours of that name.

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

### Texture, and why it is cut from your own image

A pixel by itself is only a colour, and woodland can have the same colour as a green field. So Teach also looks at the ground around each pixel. There are three choices.

- **Snippets**, the first choice. Findspot cuts 32 squares of 3 by 3 pixels from your image, at random places that stay the same from run to run, and scores every place by how much it looks like each of them. The snippets are first freed of what they have in common, so that each looks for something of its own. This is the method of [Rolf and others (2021)](https://doi.org/10.1038/s41467-021-24638-z), called MOSAIKS. Nothing is trained in it and nothing is downloaded. The 64 scores are averaged over 5 by 5 pixels and join the bands.
- **Rough and even.** Two scores after [Haralick and others (1973)](https://doi.org/10.1109/TSMC.1973.4309314): how much neighbouring pixels differ, and how even the ground is. They are quicker, and you can explain each of them in a report.
- **None.** Each pixel by itself. This keeps the edges of narrow things sharp.

We tried them on the same six areas, with images of 2021 and four draws for each figure. This test counts every kind of ground that covers at least half a percent of an area, so compare its figures with each other and not with the table above. All in this table are for a random forest.

| Area | 8 examples a class, rough and even | Snippets | 20 examples a class, rough and even | Snippets |
| --- | --- | --- | --- | --- |
| Stonehenge, England | 76% | 80% | 79% | 83% |
| Po plain, Italy | 63% | 68% | 70% | 74% |
| Angkor, Cambodia | 65% | 69% | 72% | 74% |
| Cahokia, Illinois | 66% | 67% | 70% | 74% |
| Saqqara, Egypt | 61% | 64% | 63% | 67% |
| Khabur valley, Syria | 52% | 66% | 62% | 71% |
| **All six** | **64%** | **69%** | **69%** | **74%** |

Colour alone gave 62% and 67%. With 8 examples a class, the ground without stripes was right 86% of the time with snippets and 74% with rough and even, and more of the map was striped, 36% against 27%. A support vector machine gained less: 67% against 65% with 8 examples, and 73% against 71% with 20.

Snippets take longer, about 6 seconds instead of 2 for 800 by 800 pixels with a random forest, and 16 instead of 4 with a support vector machine, on one processor core. They blur edges by a few pixels, as every measure of texture does. They were not tested on archaeological sites, or on images sharper than 10 m.

### With satellite fingerprints

One image shows one day. **Learn from satellite fingerprints too** adds what [AlphaEarth Foundations](https://arxiv.org/abs/2507.22291), a model by Google DeepMind, worked out from a whole year of optical, radar and other satellite measurements: 64 numbers for every 10 m of land, for each year from 2017 to 2025. Ground that behaves alike through the year gets similar numbers. Findspot reads the part under your image from a public archive and says beforehand how much that is, about 125 MB for 8 by 8 km. Your image is not sent anywhere.

We tried them on the same six areas, with images and fingerprints of 2021 and six draws for each figure. It counts every kind of ground in the same way as the test of texture above. All are for a random forest, and those without fingerprints have rough and even as their texture.

| Area | 8 examples a class, without | With fingerprints | 20 examples a class, without | With fingerprints |
| --- | --- | --- | --- | --- |
| Stonehenge, England | 74% | 88% | 80% | 90% |
| Po plain, Italy | 70% | 82% | 72% | 85% |
| Angkor, Cambodia | 66% | 78% | 71% | 82% |
| Cahokia, Illinois | 64% | 76% | 68% | 79% |
| Saqqara, Egypt | 60% | 73% | 64% | 76% |
| Khabur valley, Syria | 55% | 67% | 62% | 74% |

A support vector machine gained about as much. The stripes that mark unreliable places can be trusted more, too. With 8 examples a class, the ground without stripes was right 90% of the time with fingerprints and 76% without, and about as much of the map was striped, 28% with them and 26% without.

Snippets close part of the gap. Over the six areas, the map was right at 69% of the places with snippets and no fingerprints, and at 78% with fingerprints, with 8 examples a class. With 20 it was 74% and 81%. Once fingerprints are in, texture adds nothing: snippets, rough and even, and none came within 0.1 points of each other, at 78% and 82% in four draws. With a support vector machine, snippets came out a point lower than the other two. So **None** is a sound choice then, at least for images of 10 m.

Fingerprints have limits. They describe a whole year, so a flood or a mark in crops that lasted for a few weeks may hardly show in them. A narrow road or bank inside a 10 m square shares its fingerprint with what lies beside it. They were not tested on archaeological sites, on images sharper than 10 m, or on images and fingerprints from different years. The WorldCover map that we scored them against was itself made from satellite images of the same year, which may flatter them.

### With PCA components or the slope

At the top of the method, under Use as well, Teach can learn from two more things.

- **All PCA components too.** The bands repeat each other and the components do not, so two classes that differ a little in several bands can differ clearly in one component. They are added to the bands and do not replace them.
- **Slope of the ground.** The steepness in degrees, from the same open heights as the slope map.

Do not expect much from either in most maps. We tried them on the six areas above, with images of 2021 against ESA WorldCover and all kinds of ground that cover at least half a percent. The figures are averages over the six, in three to six draws, and can be compared with each other only.

| Learned from | Forest, 8 examples a class | Forest, 20 examples | Support vector machine, 8 | Support vector machine, 20 |
| --- | --- | --- | --- | --- |
| **With texture from snippets** | 69.2% | 75.7% | 67.5% | 73.6% |
| All components as well | 69.8% | 75.6% | 67.9% | 73.9% |
| The slope as well | 69.3% | 75.9% | 67.8% | 74.0% |
| Both | 69.5% | 75.9% | 67.9% | 74.5% |
| **With rough and even texture** | 64.7% | 70.6% | 64.8% | 72.2% |
| All components as well | 66.6% | 72.5% | 66.9% | 73.1% |
| The slope as well | 65.3% | 71.6% | 64.5% | 71.7% |
| The first three components in place of the bands, no texture | 58.6% | 62.6% | | |

So snippets already bring what the components would, and more. Without snippets the components helped a forest in all six areas, but a little more of the map was striped as unreliable, 27% instead of 23%. We have not tested either on classes that are about the form of the land, on archaeological classes, or together with satellite fingerprints.

### On another image

A trained model can be saved and used on another image. Light, haze, damp and the state of the plants differ from one picture to the next, so the same ground reflects something else, and the model has only seen the first.

We measured what that costs, on the same six areas of 8 by 8 km. A random forest learned from 20 examples a class on a Sentinel-2 image from 2021, with snippets as texture. It then mapped the same place about a year later, and in another season, once as it was and once after five new examples a class on the new image. The examples were drawn at random from WorldCover, six times for each figure, and scored as in the test with satellite fingerprints.

| Area | Its own image | A year later, as it is | With five new examples a class | Another season, as it is | With five new examples a class |
| --- | --- | --- | --- | --- | --- |
| Stonehenge, England | 85% | 71% | 84% | 74% | 81% |
| Po plain, Italy | 74% | 61% | 65% | 56% | 68% |
| Angkor, Cambodia | 73% | 62% | 71% | 60% | 70% |
| Cahokia, Illinois | 73% | 60% | 70% | 47% | 66% |
| Khabur valley, Syria | 72% | 61% | 65% | 57% | 64% |
| Saqqara, Egypt | 66% | 64% | 65% | 58% | 65% |
| All six | 74% | 63% | 70% | 59% | 69% |

- **Another place costs more.** Models carried between Stonehenge, the Po plain and Cahokia fell from 76% at home to 49% there. Five new examples a class brought them to 68%.
- **A few new examples win most of it back.** Twenty new ones a class, without the old model, gave 73% a year later and 74% in the other season.
- **The old examples help in the same season.** The five new ones by themselves gave 66% a year later, against 70% together with the old. In another season the old ones added about two points, and at another place none.
- **The stripes warn you, but not of everything.** They covered 29% of the model’s own image, and most of the others: 65% a year later, 73% in another season and 82% at another place. The ground without stripes was right 86% of the time at home, but 70%, 69% and 46% there.
- **Rough and even texture carries over less well.** With it instead of snippets, a model came to 69% on its own image, 57% a year later and 53% in another season. Five new examples a class brought both to 65%.
- **Both ways to learn lose.** A support vector machine, tried with two draws and with rough and even texture, came to 70% on its own image, 56% and 67% a year later without and with new examples, and 52% and 67% in another season.

A published study did better by carrying a map between neighbouring Landsat images that overlap, where the first map taught the next: each step lost about 2% ([Knorn and others 2009](https://doi.org/10.1016/j.rse.2009.01.010)). It told only forest from other ground, and learned from extensive training data.

Not tested: archaeological sites, PlanetScope, and how well saved groups or spectra carry over. Use **Check accuracy** on the new image, because the score saved with a model belongs to the image it learned from.

**The same map in other programs.** We saved a model from Teach and one from Group, both learned at Angkor in 2026, and ran them on an image of 2020 of 576,000 pixels. [`run_model.py`](run_model.py) gave the same class as Findspot at every pixel. The code of the QGIS plugin Deepness (version 0.8.0, in QGIS 4.4.0) gave another class at 18 pixels for Teach and at 1 for Group. We ran that code from a script and not through the window of the plugin. ArcGIS and R were not tried.

## Shapes with PCA components or the slope

Shapes joins neighbours that look alike in every band. Bands that show nearly the same have a vote each, so their shared brightness decides most of it. With **All PCA components, instead of the bands**, each component gets one vote, and a difference that shows in only one or two bands can draw an edge. **Slope of the ground** adds the steepness, so that banks and mounds make edges of their own.

We cut Sentinel-2 images of 27 known places into shapes at every size and kept the best one for each place. The figures are its overlap with the mapped outline.

| Built from | All 27 | 16 hillforts, mounds, tells and pyramids | 11 moats, ponds and tombs |
| --- | --- | --- | --- |
| Bands | 62% | 52% | 78% |
| All components | 69% | 63% | 78% |
| Bands and slope | 71% | 70% | 72% |
| All components and slope | 73% | 74% | 71% |

These are the best shapes there were, which you still have to find with the slider. The slope helps where a country has published fine heights. Satellite heights, 30 m apart, are too coarse for most banks and mounds, and the edge of a wood looks steep in them.

## Seasonal change, and how far to trust it

Marks in crops may show for a few weeks in a dry summer and then be gone. Seasonal change reads the same place on many dates, follows one index such as plant health at every pixel, and picks out the places that stood out from the ground beside them for a while. Click any place to see its whole season as a curve, and click the ground beside it to compare the two. Where such a map is mostly speckle, Findspot says so.

- **Where the dates come from.** Sentinel-2, Landsat or Sentinel-1, found for you, or several images of your own. PlanetScope suits it well, because it comes by almost every day. Pick its UDM2 masks together with the images, and cloud and haze are left out.
- **What to look for.** Narrow marks, up to a width that you set, or places of any size, such as floods and burnt ground. You also say on how many clear dates in a row a mark must show.
- **What you see.** Marks that were higher, lower or either, and when. How much each place changed, and when it was at its highest and lowest. Every single date, with the picture of that day beside it.
- **What you can save.** The map, every date as one band of a GeoTIFF, and the curves as a table.

On each date a pixel is compared with the middle value of the ground around it. What it always has over its surroundings is taken off, and the rest is divided by its ordinary scatter. A run of dates is as strong as its weakest date, so one odd date counts for nothing.

We tried it on the buried Roman town of Venta Icenorum in Norfolk, with 34 Sentinel-2 dates from March to October 2018, a very dry year. The street grid shows in the map of places that were lower for a while. Of the pixels on known streets, 56% were among the strongest 5% of that map. The highest and the middle value of the year did not show the streets. Some single dates around 3 July do, once you know to look there.

It has limits. Field edges, tracks and mown strips come and go too, and they light up as well. A long cloudy spell can hide a mark completely. When we hid faint marks one pixel wide in real Sentinel-2 dates for a month, many of them were missed. It has not been tried on a series of real PlanetScope images yet, only on made-up ones.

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

## Find by name, and how far to trust it

Type a word for something you can see, such as “mound”, or draw a box around one of them. The model marks everything that fits, traces the edge of each, and says how sure it is. You take off the wrong ones, and save the rest as outlines with their area, length and width.

**How it works.** The model is [SAM 3](https://github.com/facebookresearch/sam3) by Meta. It cuts each part of the picture into 72 by 72 squares and describes every square by 256 numbers. It turns your word, or your boxed example, into numbers of the same kind. Then it proposes 200 outlines and works out how well each fits what you asked for. One more figure says whether there is anything of the kind in the picture at all. How sure it is, in the app, is these two figures multiplied. It puts the places in order, and is not a chance of being right.

**What it learned from.** Pictures and videos with about 4 million different phrases, mostly of everyday things. It was not trained on satellite images. So say what can be seen and not what it means. When words fail, box an example. [Dabaja and Celik (2026)](https://arxiv.org/abs/2607.09583) found the same on satellite and aerial images: words alone did poorly, and one example made it much better.

**What it needs.** A graphics card that the browser can use, a recent Chrome or Edge, about 2 GB of memory, and a download of about 390 MB on the first run. The app says so before anything is fetched. Without a card the method does not run, and Find alike is offered instead.

<p align="center">
  <img src="images/find-by-name.jpg" width="640" alt="An aerial photo of the mounds at Moundville, with 17 yellow outlines and their numbers" />
  <br />
  <em>What the word “mound” marked at Moundville, Alabama. 15 of the 17 are mounds that OpenStreetMap names, and 5 and 8 are not on it. Photo of July 2025: USDA National Agriculture Imagery Program</em>
</p>

We scored it on known sites in six areas, using their positions in OpenStreetMap. Each area was looked at once, as one picture. The figures are for places from 50% sure on, which is where the slider starts. An example’s own site is not counted. The four searches with an example each started from another site.

| Area and image | Asked with | Places marked | Right | Known sites |
| --- | --- | --- | --- | --- |
| Mounds at Moundville, Alabama, NAIP | “mound” | 17 | 15 | 22 |
| | one example, four searches | 14, 18, 22, 7 | 12, 13, 15, 0 | 21 |
| Kofun tombs at Mozu, Japan, Sentinel-2 | “pond” | 6 | 5 | 9 |
| | one example, four searches | 6, 9, 9, 10 | 5, 5, 5, 5 | 8 |
| Kofun tombs at Furuichi, Japan, Sentinel-2 | “island”, “forest”, “pond” | 0 | 0 | 16 |
| | one example, four searches | 18, 16, 16, 17 | 9, 7, 7, 7 | 15 |
| Tells and villages, Khabur valley, Syria, Sentinel-2 | “mound”, “village”, “hill” | 0 | 0 | 14 |
| | one example, four searches | 49, 48, 45, 0 | 10, 9, 8, 0 | 13 |
| Low mounds at Cahokia, Illinois, NAIP | “mound”, “hill” | 0 | 0 | 8 |
| | one example, four searches | 2, 0, 15, 0 | 0, 0, 2, 0 | 7 |
| Pyramids, Saqqara to Dahshur, Egypt, Sentinel-2 | “pyramid”, “mound” | 0 | 0 | 17 |
| | one example, four searches | 0, 0, 1, 0 | 0, 0, 1, 0 | 16 |

- **What stands out, it finds.** In the Khabur valley, most of the places that count as wrong are villages that the map does not name, as far as we can tell by eye.
- **What is low or worn, it misses.** At Cahokia and Saqqara it all but failed, and looking at four closer parts helped little. “Mound” then marked 2 places at Cahokia and 1 was right. One boxed pyramid led to 3 others at most, among up to 13 marks.
- **The word matters.** “Circle” marked 118 round fields in a picture of irrigated land, and “circular field” marked none.
- **An example can be carried to another picture of the same kind.** A tomb boxed at Mozu found 6 of 16 at Furuichi, and one boxed at Furuichi found 6 of 9 at Mozu. Between the two aerial photos it mostly failed: 3 of 22 at Moundville and none at Cahokia.

These scores are not comparable with those of Find alike, because the lists of known sites differ.

**What was changed to fit a browser.** The weights are stored in 4 and 8 bits, and the widest steps are done in slices. On an aerial photo of Moundville the smaller files marked the same 17 mounds as the full ones. Words on the list were read beforehand with the full word reader of SAM 3. Any other word is read by a smaller one, from [SAM3-LiteText](https://arxiv.org/abs/2602.12173), which misses more. [The notes beside the files](../public/models/sam3/README.md) say how they were made.

**What we could not test.** No real graphics card was at hand. We ran all three parts through WebGPU, which is how a browser reaches the card, on a driver that imitates one. The numbers from the picture reader agreed with those of the processor to within a thousandth, and the finder marked the same 15 places as the full model, with outlines that overlapped by 99.7%. How long a part takes on your card is not known before the first run. Findspot measures it then, and tells you before the next one.

## Field boundaries, and how far to trust them

The fields in Layers are not worked out by Findspot. They come from the [Global Data, 2nd edition](https://source.coop/ftw/global-data-2e) of Fields of The World and Taylor Geospatial, one set for each year from 2017 to 2025. A deep learning model looked at four Sentinel-2 pictures of each year and gave every 2.5 m of ground a chance of lying inside a field, and of lying on a border. Findspot joins the fields that lie across two map tiles and leaves out corners that move an edge by less than 2 m. For 8 by 8 km around six places, the areas that it gets agree with those in the data to within 1%, for the middle field of each place.

- **How right they are.** The second edition has not been checked against the ground. The first edition was checked for 2024, with the field registers of three countries ([Robinson and others 2026](https://arxiv.org/abs/2605.11055)). Of the ground that it called field, 90% was field in Austria, 87% in Latvia and 65% in Finland. That test did not ask whether the borders between fields were right.
- **Certainty** is the model's own figure. Its makers say that it is not a measured chance, so use it only to rank fields.
- **Small fields.** In our own look at the six places, large fields in England and Italy followed the picture well, and narrow strips in the Khabur valley ran together.
- **Two years cannot be compared.** Around Angkor there are 6,397 fields in 2020 and 1,458 in 2024 in the same 8 by 8 km, and the ground is unlikely to have changed that much.

## Published sources

These are the papers that the app names beside each method. The small print says what each one is for. "Free to read" means that anybody can open the whole text without paying. The sources of the published indices are in [INDICES.md](INDICES.md#papers).

### Highlight

- Agapiou, A., Alexakis, D., Sarris, A. and Hadjimitsis, D. (2013). [Orthogonal equations of multi-spectral satellite imagery for the identification of un-excavated archaeological sites](https://doi.org/10.3390/rs5126560). Remote Sensing 5(12), 6560–6586. Free to read. <sub>Band scores made to find buried sites.</sub>
- Lasaponara, R. and Masini, N. (2007). [Detection of archaeological crop marks by using satellite QuickBird multispectral imagery](https://doi.org/10.1016/j.jas.2006.04.014). Journal of Archaeological Science 34(2), 214–221. <sub>Crop marks brought out in satellite pictures.</sub>
- Montero, D., Aybar, C., Mahecha, M. D., Martinuzzi, F., Söchting, M. and Wieneke, S. (2023). [A standardized catalogue of spectral indices to advance the use of remote sensing in Earth system research](https://doi.org/10.1038/s41597-023-02096-0). Scientific Data 10, 197. Free to read. <sub>The catalogue behind “Find another index”, with the formula and the source of each.</sub>
- Jolliffe, I. T. and Cadima, J. (2016). [Principal component analysis: a review and recent developments](https://doi.org/10.1098/rsta.2015.0202). Philosophical Transactions of the Royal Society A 374, 20150202. Free to read. <sub>How principal components work.</sub>
- Peña-Villasenín, S., Gil-Docampo, M. and Ortiz-Sanz, J. (2024). [Hidden archaeological remains in heterogeneous vegetation: a crop marks study in fortified settlements of northwestern Iberian Peninsula](https://doi.org/10.3390/rs16213923). Remote Sensing 16(21), 3923. Free to read. <sub>Crop marks that components brought out.</sub>
- Crist, E. P. and Cicone, R. C. (1984). [A physically-based transformation of Thematic Mapper data: the TM Tasseled Cap](https://doi.org/10.1109/TGRS.1984.350619). IEEE Transactions on Geoscience and Remote Sensing GE-22(3), 256–263. <sub>Fixed amounts of the bands, used in the same way on any date.</sub>
- Eklundh, L. and Singh, A. (1993). [A comparative analysis of standardised and unstandardised Principal Components Analysis in remote sensing](https://doi.org/10.1080/01431169308953962). International Journal of Remote Sensing 14(7), 1359–1370. <sub>Why the bands are put on a common scale first.</sub>

### Threshold

- Otsu, N. (1979). [A threshold selection method from gray-level histograms](https://doi.org/10.1109/TSMC.1979.4310076). IEEE Transactions on Systems, Man, and Cybernetics 9(1), 62–66. <sub>Letting the values themselves decide where to cut.</sub>
- Fisher, W. D. (1958). [On grouping for maximum homogeneity](https://doi.org/10.2307/2281952). Journal of the American Statistical Association 53(284), 789–798. <sub>The best way to cut values into more than two groups, later known in mapping as natural breaks.</sub>
- Ji, L., Zhang, L. and Wylie, B. (2009). [Analysis of dynamic thresholds for the normalized difference water index](https://doi.org/10.14358/PERS.75.11.1307). Photogrammetric Engineering and Remote Sensing 75(11), 1307–1317. <sub>Why one limit does not fit every image.</sub>
- Sezgin, M. and Sankur, B. (2004). [Survey over image thresholding techniques and quantitative performance evaluation](https://doi.org/10.1117/1.1631315). Journal of Electronic Imaging 13(1), 146–165. <sub>40 ways to place a limit, compared.</sub>
- Reis, L. G. d. M. and others (2021). [Uncertainties involved in the use of thresholds for the detection of water bodies in multitemporal analysis from Landsat-8 and Sentinel-2 images](https://doi.org/10.3390/s21227494). Sensors 21(22), 7494. Free to read. <sub>How far limits for water move between dates and satellites.</sub>
- McFeeters, S. K. (1996). [The use of the Normalized Difference Water Index (NDWI) in the delineation of open water features](https://doi.org/10.1080/01431169608948714). International Journal of Remote Sensing 17(7), 1425–1432. <sub>Where 0 as the limit for water comes from.</sub>
- United States Geological Survey (2018). [NDVI, the foundation for remote sensing phenology](https://www.usgs.gov/special-topics/remote-sensing-phenology/science/ndvi-foundation-remote-sensing-phenology). USGS, Remote Sensing Phenology. Free to read. <sub>What values of NDVI usually stand for.</sub>
- FAO (2006). [Guidelines for soil description, 4th edition](https://www.fao.org/4/a0541e/a0541e.pdf). Food and Agriculture Organization of the United Nations, Rome. Free to read. <sub>The slope classes, in table 7.</sub>
- Rosenfeld, A. and Pfaltz, J. L. (1966). [Sequential operations in digital picture processing](https://www.cs.virginia.edu/~jlp/66.sequential.op.pdf). Journal of the ACM 13(4), 471–494. Free to read. <sub>Joining pixels into connected patches.</sub>
- Huang, X., Lu, Q., Zhang, L. and Plaza, A. (2014). [New postprocessing methods for remote sensing image classification: A systematic study](https://doi.org/10.1109/TGRS.2014.2308192). IEEE Transactions on Geoscience and Remote Sensing 52(11), 7140–7159. <sub>Ways to tidy up a finished map, compared.</sub>
- Olofsson, P., Foody, G. M., Herold, M., Stehman, S. V., Woodcock, C. E. and Wulder, M. A. (2014). [Good practices for estimating area and assessing accuracy of land change](https://doi.org/10.1016/j.rse.2014.02.015). Remote Sensing of Environment 148, 42–57. <sub>Reporting an area with its uncertainty.</sub>

### Group

- Lloyd, S. (1982). [Least squares quantization in PCM](https://doi.org/10.1109/TIT.1982.1056489). IEEE Transactions on Information Theory 28(2), 129–137. <sub>The method itself.</sub>
- Jain, A. K. (2010). [Data clustering: 50 years beyond K-means](https://doi.org/10.1016/j.patrec.2009.09.011). Pattern Recognition Letters 31(8), 651–666. <sub>What grouping can and cannot tell you.</sub>
- Arthur, D. and Vassilvitskii, S. (2007). [k-means++: The advantages of careful seeding](https://theory.stanford.edu/~sergei/papers/kMeansPP-soda.pdf). Proceedings of the 18th ACM-SIAM Symposium on Discrete Algorithms, 1027–1035. Free to read. <sub>Choosing good starting points.</sub>
- Jolliffe, I. T. and Cadima, J. (2016). [Principal component analysis: a review and recent developments](https://doi.org/10.1098/rsta.2015.0202). Philosophical Transactions of the Royal Society A 374, 20150202. Free to read. <sub>Finding what bands have in common.</sub>
- Huang, X., Lu, Q., Zhang, L. and Plaza, A. (2014). [New postprocessing methods for remote sensing image classification: A systematic study](https://doi.org/10.1109/TGRS.2014.2308192). IEEE Transactions on Geoscience and Remote Sensing 52(11), 7140–7159. <sub>Ways to tidy up a finished map, compared.</sub>

### Find unusual

- Reed, I. S. and Yu, X. (1990). [Adaptive multiple-band CFAR detection of an optical pattern with unknown spectral distribution](https://doi.org/10.1109/29.60107). IEEE Transactions on Acoustics, Speech, and Signal Processing 38(10), 1760–1770. <sub>The method itself.</sub>
- Matteoli, S., Diani, M. and Corsini, G. (2010). [A tutorial overview of anomaly detection in hyperspectral images](https://doi.org/10.1109/MAES.2010.5546306). IEEE Aerospace and Electronic Systems Magazine 25(7), 5–28. <sub>Its many versions, explained.</sub>
- Tilton, J. C., Comer, D. C., Priebe, C. E., Sussman, D. and Chen, L. (2012). [Refinement of a method for identifying probable archaeological sites from remotely sensed data](https://ntrs.nasa.gov/citations/20120011782). NASA Goddard Space Flight Center. Free to read. <sub>Archaeological sites compared with rings of ground around them.</sub>
- Chang, C.-I. and Chiang, S.-S. (2002). [Anomaly detection and classification for hyperspectral imagery](https://doi.org/10.1109/TGRS.2002.800280). IEEE Transactions on Geoscience and Remote Sensing 40(6), 1314–1325. <sub>What is unlike its surroundings, and what is rare in the image.</sub>
- Liu, W.-M. and Chang, C.-I. (2013). [Multiple-window anomaly detection for hyperspectral imagery](https://doi.org/10.1109/JSTARS.2013.2239959). IEEE Journal of Selected Topics in Applied Earth Observations and Remote Sensing 6(2), 644–658. <sub>Looking for several sizes at once.</sub>

- Taitano, Y. P., Geier, B. A. and Bauer, K. W. (2010). [A locally adaptable iterative RX detector](https://doi.org/10.1155/2010/341908). EURASIP Journal on Advances in Signal Processing 2010, 341908. Free to read. <sub>Images with very many bands, where the first components alone did help.</sub>

### Find material

- Manolakis, D., Marden, D. and Shaw, G. A. (2003). [Hyperspectral image processing for automatic target detection applications](https://archive.ll.mit.edu/publications/journal/pdf/vol14_no1/14_1hyperspectralprocessing.pdf). Lincoln Laboratory Journal 14(1), 79–116. Free to read. <sub>The matched filter and its relatives.</sub>
- Sivitskis, A. J., Lehner, J. W., Harrower, M. J. and others (2019). [Detecting and mapping slag heaps at ancient copper production sites in Oman](https://doi.org/10.3390/rs11243014). Remote Sensing 11(24), 3014. Free to read. <sub>Finding ancient copper slag with a matched filter, and what it got wrong.</sub>
- Kraut, S., Scharf, L. L. and McWhorter, L. T. (2001). [Adaptive subspace detectors](https://doi.org/10.1109/78.890324). IEEE Transactions on Signal Processing 49(1), 1–16. <sub>The cosine estimator, ACE.</sub>
- Manolakis, D., Lockwood, R., Cooley, T. and Jacobson, J. (2009). [Is there a best hyperspectral detection algorithm?](https://doi.org/10.1117/12.816917). Algorithms and Technologies for Multispectral, Hyperspectral, and Ultraspectral Imagery XV, Proceedings of SPIE 7334, 733402. <sub>Why these two hold their own against newer methods.</sub>

### Unmix

- Keshava, N. and Mustard, J. F. (2002). [Spectral unmixing](https://doi.org/10.1109/79.974727). IEEE Signal Processing Magazine 19(1), 44–57. <sub>The idea and its limits.</sub>
- Small, C. and Sousa, D. (2022). [The Sentinel 2 MSI spectral mixing space](https://doi.org/10.3390/rs14225748). Remote Sensing 14(22), 5748. Free to read. <sub>Soil, plants and dark ground as the corners of nearly every Sentinel-2 image.</sub>
- Zortea, M. and Plaza, A. (2009). [Spatial preprocessing for endmember extraction](https://doi.org/10.1109/TGRS.2009.2014945). IEEE Transactions on Geoscience and Remote Sensing 47(8), 2679–2693. <sub>Why to look for pure materials where the ground is even.</sub>
- Winter, M. E. (1999). [N-FINDR: an algorithm for fast autonomous spectral end-member determination in hyperspectral data](https://doi.org/10.1117/12.366289). Imaging Spectrometry V, Proceedings of SPIE 3753, 266–275. <sub>Finding the purest pixels.</sub>
- Heinz, D. C. and Chang, C.-I. (2001). [Fully constrained least squares linear spectral mixture analysis method for material quantification in hyperspectral imagery](https://doi.org/10.1109/36.911111). IEEE Transactions on Geoscience and Remote Sensing 39(3), 529–545. <sub>Working out shares that add up to one.</sub>

### Teach

**Random forest**

- Breiman, L. (2001). [Random forests](https://doi.org/10.1023/A:1010933404324). Machine Learning 45(1), 5–32. <sub>The method itself.</sub>
- Belgiu, M. and Drăguţ, L. (2016). [Random forest in remote sensing: A review of applications and future directions](https://doi.org/10.1016/j.isprsjprs.2016.01.011). ISPRS Journal of Photogrammetry and Remote Sensing 114, 24–31. <sub>How it does on satellite images.</sub>
- Orengo, H. A., Conesa, F. C., Garcia-Molsosa, A., Lobo, A., Green, A. S., Madella, M. and Petrie, C. A. (2020). [Automated detection of archaeological mounds using machine-learning classification of multisensor and multitemporal satellite data](https://doi.org/10.1073/pnas.2005583117). Proceedings of the National Academy of Sciences 117(31), 18240–18250. Free to read. <sub>Finding ancient mounds with it.</sub>
- Probst, P. and Boulesteix, A.-L. (2018). [To tune or not to tune the number of trees in random forest](https://www.jmlr.org/papers/v18/17-269.html). Journal of Machine Learning Research 18(181), 1–18. Free to read. <sub>How many trees are enough.</sub>

**Support vector machine**

- Cortes, C. and Vapnik, V. (1995). [Support-vector networks](https://doi.org/10.1007/BF00994018). Machine Learning 20(3), 273–297. <sub>The method itself.</sub>
- Mountrakis, G., Im, J. and Ogole, C. (2011). [Support vector machines in remote sensing: A review](https://doi.org/10.1016/j.isprsjprs.2010.11.001). ISPRS Journal of Photogrammetry and Remote Sensing 66(3), 247–259. <sub>How it does on satellite images.</sub>
- Thabeng, O. L., Adam, E. and Merlo, S. (2023). [Evaluating the performance of geographic object-based image analysis in mapping archaeological landscapes previously occupied by farming communities: A case of Shashi–Limpopo Confluence Area](https://doi.org/10.3390/rs15235491). Remote Sensing 15(23), 5491. Free to read. <sub>Finding old farming settlements with it, beside a random forest.</sub>
- Fan, R.-E., Chen, P.-H. and Lin, C.-J. (2005). [Working set selection using second order information for training support vector machines](https://jmlr.org/papers/v6/fan05a.html). Journal of Machine Learning Research 6, 1889–1918. Free to read. <sub>How the border is found.</sub>
- Hsu, C.-W., Chang, C.-C. and Lin, C.-J. (2003). [A practical guide to support vector classification](https://www.csie.ntu.edu.tw/~cjlin/papers/guide/guide.pdf). National Taiwan University, updated since. Free to read. <sub>Choosing C and gamma, step by step.</sub>
- Varma, S. and Simon, R. (2006). [Bias in error estimation when using cross-validation for model selection](https://doi.org/10.1186/1471-2105-7-91). BMC Bioinformatics 7, 91. Free to read. <sub>Testing it fairly when tests also choose its settings.</sub>
- Lin, H.-T., Lin, C.-J. and Weng, R. C. (2007). [A note on Platt’s probabilistic outputs for support vector machines](https://doi.org/10.1007/s10994-007-5018-6). Machine Learning 68(3), 267–276. <sub>Turning distance from the border into a chance.</sub>
- Price, D., Knerr, S., Personnaz, L. and Dreyfus, G. (1994). [Pairwise neural network classifiers with probabilistic outputs](https://proceedings.neurips.cc/paper_files/paper/1994/hash/210f760a89db30aa72ca258a3483cc7f-Abstract.html). Advances in Neural Information Processing Systems 7. Free to read. <sub>Joining the chances of several classes.</sub>
- Guyon, I., Weston, J., Barnhill, S. and Vapnik, V. (2002). [Gene selection for cancer classification using support vector machines](https://doi.org/10.1023/A:1012487302797). Machine Learning 46, 389–422. <sub>Judging what it relied on.</sub>

**With either**

- Brown, C. F., Kazmierski, M. R., Pasquarella, V. J. and others (2025). [AlphaEarth Foundations: An embedding field model for accurate and efficient global mapping from sparse label data](https://arxiv.org/abs/2507.22291). arXiv:2507.22291. Free to read. <sub>How the satellite fingerprints were made and tested.</sub>
- Rolf, E., Proctor, J., Carleton, T., Bolliger, I., Shankar, V., Ishihara, M., Recht, B. and Hsiang, S. (2021). [A generalizable and accessible approach to machine learning with global satellite imagery](https://doi.org/10.1038/s41467-021-24638-z). Nature Communications 12, 4392. Free to read. <sub>Texture from snippets of the images themselves.</sub>
- Khatami, R., Mountrakis, G. and Stehman, S. V. (2016). [A meta-analysis of remote sensing research on supervised pixel-based land-cover image classification processes: General guidelines for practitioners and future research](https://doi.org/10.1016/j.rse.2016.02.028). Remote Sensing of Environment 177, 89–100. <sub>How much data from other sources adds to a map, over many studies.</sub>
- Rodríguez, J. J., Kuncheva, L. I. and Alonso, C. J. (2006). [Rotation Forest: A new classifier ensemble method](https://lucykuncheva.co.uk/papers/jrlkcatpami06.pdf). IEEE Transactions on Pattern Analysis and Machine Intelligence 28(10), 1619–1630. Free to read. <sub>Trees that learn from components, set against a random forest.</sub>
- Haralick, R. M., Shanmugam, K. and Dinstein, I. (1973). [Textural features for image classification](https://doi.org/10.1109/TSMC.1973.4309314). IEEE Transactions on Systems, Man, and Cybernetics SMC-3(6), 610–621. <sub>Measuring texture.</sub>
- Meyer, H. and Pebesma, E. (2021). [Predicting into unknown space? Estimating the area of applicability of spatial prediction models](https://doi.org/10.1111/2041-210X.13650). Methods in Ecology and Evolution 12(9), 1620–1633. Free to read. <sub>Marking where a map is unreliable.</sub>
- Huang, X., Lu, Q., Zhang, L. and Plaza, A. (2014). [New postprocessing methods for remote sensing image classification: A systematic study](https://doi.org/10.1109/TGRS.2014.2308192). IEEE Transactions on Geoscience and Remote Sensing 52(11), 7140–7159. <sub>Ways to tidy up a finished map, compared.</sub>
- Olofsson, P., Foody, G. M., Herold, M., Stehman, S. V., Woodcock, C. E. and Wulder, M. A. (2014). [Good practices for estimating area and assessing accuracy of land change](https://doi.org/10.1016/j.rse.2014.02.015). Remote Sensing of Environment 148, 42–57. <sub>Reporting how accurate a map is.</sub>
- Knorn, J., Rabe, A., Radeloff, V. C., Kuemmerle, T., Kozak, J. and Hostert, P. (2009). [Land cover mapping of large areas using chain classification of neighboring Landsat satellite images](https://doi.org/10.1016/j.rse.2009.01.010). Remote Sensing of Environment 113(5), 957–964. <sub>Carrying a trained map from image to image.</sub>
- Woodcock, C. E., Macomber, S. A., Pax-Lenney, M. and Cohen, W. B. (2001). [Monitoring large areas for forest change using Landsat: Generalization across space, time and Landsat sensors](https://digitalcommons.unl.edu/usdafsfacpub/171). Remote Sensing of Environment 78, 194–203. Free to read. <sub>Using a trained model at other places and dates.</sub>
- Aszkowski, P., Ptak, B., Kraft, M., Pieczyński, D. and Drapikowski, P. (2023). [Deepness: Deep neural remote sensing plugin for QGIS](https://doi.org/10.1016/j.softx.2023.101495). SoftwareX 23, 101495. Free to read. <sub>The QGIS plugin that runs saved models.</sub>

### Compare

- Singh, A. (1989). [Digital change detection techniques using remotely-sensed data](https://doi.org/10.1080/01431168908903939). International Journal of Remote Sensing 10(6), 989–1003. <sub>The ways to find change, side by side.</sub>
- Casana, J. and Laugier, E. J. (2017). [Satellite imagery-based monitoring of archaeological site damage in the Syrian civil war](https://doi.org/10.1371/journal.pone.0188589). PLOS ONE 12(11), e0188589. Free to read. <sub>Damage to ancient sites seen from space.</sub>
- Rousseeuw, P. J. and Croux, C. (1993). [Alternatives to the median absolute deviation](https://doi.org/10.1080/01621459.1993.10476408). Journal of the American Statistical Association 88(424), 1273–1283. <sub>Measuring scatter without being fooled by a few big changes.</sub>
- Schott, J. R., Salvaggio, C. and Volchok, W. J. (1988). [Radiometric scene normalization using pseudoinvariant features](https://doi.org/10.1016/0034-4257(88)90116-2). Remote Sensing of Environment 26(1), 1–16. <sub>Taking off what differs between two dates everywhere.</sub>
- Huang, X., Lu, Q., Zhang, L. and Plaza, A. (2014). [New postprocessing methods for remote sensing image classification: A systematic study](https://doi.org/10.1109/TGRS.2014.2308192). IEEE Transactions on Geoscience and Remote Sensing 52(11), 7140–7159. <sub>Ways to tidy up a finished map, compared.</sub>

### Seasonal change

- Agapiou, A., Hadjimitsis, D. G., Sarris, A., Georgopoulos, A. and Alexakis, D. D. (2013). [Optimum temporal and spectral window for monitoring crop marks over archaeological remains in the Mediterranean region](https://doi.org/10.1016/j.jas.2012.10.036). Journal of Archaeological Science 40(3), 1479–1492. <sub>How short the best time for crop marks is.</sub>
- Abate, N., Elfadaly, A., Masini, N. and Lasaponara, R. (2020). [Multitemporal 2016-2018 Sentinel-2 data enhancement for landscape archaeology: the case study of the Foggia province, southern Italy](https://doi.org/10.3390/rs12081309). Remote Sensing 12(8), 1309. Free to read. <sub>Buried sites in three years of Sentinel-2 images.</sub>
- Agapiou, A., Hegyi, A. and Stavilă, A. (2023). [Observations of archaeological proxies through phenological analysis over the megafort of Csanádpalota-Juhász T. tanya in Hungary using Sentinel-2 images](https://doi.org/10.3390/rs15020464). Remote Sensing 15(2), 464. Free to read. <sub>Yearly curves over a buried fort.</sub>
- Hesse, R. (2010). [LiDAR-derived Local Relief Models: a new tool for archaeological prospection](https://doi.org/10.1002/arp.374). Archaeological Prospection 17(2), 67–72. <sub>The same first step for heights: taking off the wide forms, so that small ones show.</sub>
- Rousseeuw, P. J. and Croux, C. (1993). [Alternatives to the median absolute deviation](https://doi.org/10.1080/01621459.1993.10476408). Journal of the American Statistical Association 88(424), 1273–1283. <sub>Measuring scatter without being fooled by a few odd dates.</sub>
- Zhu, Z., Woodcock, C. E. and Olofsson, P. (2012). [Continuous monitoring of forest disturbance using all available Landsat imagery](https://doi.org/10.1016/j.rse.2011.10.030). Remote Sensing of Environment 122, 75–91. <sub>Why several dates in a row make a change believable.</sub>
- Eilers, P. H. C. (2003). [A perfect smoother](https://doi.org/10.1021/ac034173t). Analytical Chemistry 75(14), 3631–3636. <sub>The smooth curve.</sub>
- Jönsson, P. and Eklundh, L. (2004). [TIMESAT: a program for analyzing time-series of satellite sensor data](https://doi.org/10.1016/j.cageo.2004.05.006). Computers & Geosciences 30(8), 833–845. <sub>Reading seasons from such curves.</sub>
- Zhu, Z. and Woodcock, C. E. (2014). [Automated cloud, cloud shadow, and snow detection in multitemporal Landsat data: An algorithm designed specifically for monitoring land cover change](https://doi.org/10.1016/j.rse.2014.06.012). Remote Sensing of Environment 152, 217–234. <sub>Finding missed cloud by comparing dates.</sub>

### Shapes

- Achanta, R. and Süsstrunk, S. (2017). [Superpixels and polygons using simple non-iterative clustering](https://openaccess.thecvf.com/content_cvpr_2017/html/Achanta_Superpixels_and_Polygons_CVPR_2017_paper.html). IEEE Conference on Computer Vision and Pattern Recognition, 4651–4660. Free to read. <sub>Cutting an image into small even pieces.</sub>
- Beaulieu, J.-M. and Goldberg, M. (1989). [Hierarchy in picture segmentation: a stepwise optimization approach](https://doi.org/10.1109/34.16711). IEEE Transactions on Pattern Analysis and Machine Intelligence 11(2), 150–163. <sub>Joining them step by step.</sub>
- Trier, Ø. D., Larsen, S. Ø. and Solberg, R. (2009). [Automatic detection of circular structures in high-resolution satellite images of agricultural land](https://doi.org/10.1002/arp.339). Archaeological Prospection 16(1), 1–15. <sub>Finding round ancient features in fields.</sub>
- Zingman, I., Saupe, D., Penatti, O. A. B. and Lambers, K. (2016). [Detection of fragmented rectangular enclosures in very high resolution remote sensing images](https://scholarlypublications.universiteitleiden.nl/handle/1887/3156937). IEEE Transactions on Geoscience and Remote Sensing 54(8), 4580–4593. Free to read. <sub>Finding ruined rectangular enclosures in the Alps.</sub>
- Koepfler, G., Lopez, C. and Morel, J. M. (1994). [A multiscale algorithm for image segmentation by variational method](https://doi.org/10.1137/0731015). SIAM Journal on Numerical Analysis 31(1), 282–299. <sub>Which neighbours to join first.</sub>
- Rosin, P. L. (1999). [Measuring rectangularity](https://doi.org/10.1007/s001380050101). Machine Vision and Applications 11(4), 191–196. <sub>Measuring how rectangular a shape is.</sub>
- Žunić, J., Hirota, K. and Rosin, P. L. (2010). [A Hu moment invariant as a shape circularity measure](https://doi.org/10.1016/j.patcog.2009.06.017). Pattern Recognition 43(1), 47–57. <sub>Measuring how round it is.</sub>
- Stojmenović, M. and Žunić, J. (2008). [Measuring elongation from shape boundary](https://doi.org/10.1007/s10851-007-0039-0). Journal of Mathematical Imaging and Vision 30(1), 73–85. <sub>Measuring how long and thin it is.</sub>

### Outline

- Kirillov, A. and others (2023). [Segment Anything](https://openaccess.thecvf.com/content/ICCV2023/html/Kirillov_Segment_Anything_ICCV_2023_paper.html). IEEE/CVF International Conference on Computer Vision, 4015–4026. Free to read. <sub>The idea, and how such a model learns.</sub>
- Osco, L. P., Wu, Q., de Lemos, E. L., Gonçalves, W. N., Ramos, A. P. M., Li, J. and Marcato Junior, J. (2023). [The Segment Anything Model (SAM) for remote sensing applications: From zero to one shot](https://doi.org/10.1016/j.jag.2023.103540). International Journal of Applied Earth Observation and Geoinformation 124, 103540. Free to read. <sub>How it does on satellite and aerial images.</sub>
- Zhang, C., Han, D., Qiao, Y., Kim, J. U., Bae, S.-H., Lee, S. and Hong, C. S. (2023). [Faster Segment Anything: Towards lightweight SAM for mobile applications](https://arxiv.org/abs/2306.14289). arXiv 2306.14289. Free to read. <sub>The smaller model used here.</sub>
- Ji, W., Li, J., Bi, Q., Liu, T., Li, W. and Cheng, L. (2024). [Segment Anything is not always perfect: An investigation of SAM on different real-world applications](https://doi.org/10.1007/s11633-023-1385-0). Machine Intelligence Research 21(4), 617–630. Free to read. <sub>Where such a model does well, and where it does not.</sub>

### Find alike

- Maninis, K.-K. and others (2025). [TIPS: Text-Image Pretraining with Spatial awareness](https://arxiv.org/abs/2410.16512). International Conference on Learning Representations. Free to read. <sub>The model used here.</sub>
- Guo, J. and others (2025). [DeepAndes: A self-supervised vision foundation model for multispectral remote sensing imagery of the Andes](https://doi.org/10.1109/JSTARS.2025.3619423). IEEE Journal of Selected Topics in Applied Earth Observations and Remote Sensing 18, 26983–26999. Free to read. <sub>The same kind of search for sites in the Andes.</sub>
- Manning, C. D., Raghavan, P. and Schütze, H. (2008). [Introduction to Information Retrieval](https://nlp.stanford.edu/IR-book/html/htmledition/the-rocchio71-algorithm-1.html). Cambridge University Press, chapter 9. Free to read. <sub>Learning from right and wrong answers.</sub>
- Corley, I., Robinson, C., Dodhia, R., Lavista Ferres, J. M. and Najafirad, P. (2024). [Revisiting pre-trained remote sensing model benchmarks: Resizing and normalization matters](https://openaccess.thecvf.com/content/CVPR2024W/PBVS/html/Corley_Revisiting_Pre-trained_Remote_Sensing_Model_Benchmarks_Resizing_and_Normalization_Matters_CVPRW_2024_paper.html). IEEE/CVF Conference on Computer Vision and Pattern Recognition Workshops, 3162–3172. Free to read. <sub>How models that learned from ordinary photos do on satellite images.</sub>

### Find by name

- Carion, N. and others (2026). [SAM 3: Segment Anything with Concepts](https://arxiv.org/abs/2511.16719). International Conference on Learning Representations. Free to read. <sub>The model used here.</sub>
- Dabaja, M. and Celik, T. (2026). [Promptable Concept Segmentation from Above: Evaluating Zero-Shot Textual and Visual Prompting of SAM 3 in Remote Sensing](https://arxiv.org/abs/2607.09583). arXiv 2607.09583. Free to read. <sub>How it does on satellite and aerial images, with words and with examples.</sub>
- Zeng, C., Jiang, Y., Gao, G., Wang, S., Danier, D., Zhu, B., Rudinac, S., Bull, D. and Zhang, F. (2026). [SAM3-LiteText: An Anatomical Study of the SAM3 Text Encoder for Efficient Vision-Language Segmentation](https://arxiv.org/abs/2602.12173). arXiv 2602.12173. Free to read. <sub>The small reader for words that are not on the list.</sub>

### Field boundaries

- Robinson, C., Muhawenayo, G., Khanal, S. and others (2026). [The first global agricultural field boundary map at 10 m resolution](https://arxiv.org/abs/2605.11055). arXiv:2605.11055. Free to read. <sub>How the first edition of the map was made and checked.</sub>
- Kerner, H., Chaudhari, S., Ghosh, A. and others (2024). [Fields of The World: A machine learning benchmark dataset for global agricultural field boundary segmentation](https://arxiv.org/abs/2409.16252). arXiv:2409.16252. Free to read. <sub>The examples behind such models, and how well models do.</sub>
- Traviglia, A. and Torsello, A. (2017). [Landscape pattern detection in archaeological remote sensing](https://doi.org/10.3390/geosciences7040128). Geosciences 7(4), 128. Free to read. <sub>Finding ancient field systems by the direction of today's borders.</sub>
