# The methods, and how far to trust them

<sub>What each method answers, how it works, how we tested it, and where it goes wrong. Back to the [README](../README.md).</sub>

- [The eleven methods](#the-eleven-methods)
- [Highlight: start with the strongest patterns](#highlight-start-with-the-strongest-patterns)
- [Group, and how it weighs the bands](#group-and-how-it-weighs-the-bands)
- [Find unusual, and what it brings up](#find-unusual-and-what-it-brings-up)
- [Find material, and how far to trust it](#find-material-and-how-far-to-trust-it)
- [Unmix, and how far to trust it](#unmix-and-how-far-to-trust-it)
- [Teach, and which way to learn](#teach-and-which-way-to-learn)
- [Seasonal change, and how far to trust it](#seasonal-change-and-how-far-to-trust-it)
- [Outline, and how far to trust it](#outline-and-how-far-to-trust-it)
- [Find alike, and how far to trust it](#find-alike-and-how-far-to-trust-it)

---

## The eleven methods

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

Results are leads to check, not proof. The published research behind each method stands under its description in the app, with links, and **Help** lists all of it.

## Highlight: start with the strongest patterns

Bands mostly repeat each other. A principal component analysis mixes them into new pictures, called components, that do not, and puts the ones that show the most differences first. Findspot recommends it as the first step, because it shows what stands out in an image before you decide what to look for.

- **One component at a time.** The strongest opens by itself, and each of the others is one click away. A line under the bars says which bands make it up.
- **The table of results.** It shows how much of the differences each component holds and how much of each band goes into it. Notes below it explain every number with examples from your own image. The recipe file keeps the whole table.
- **Pattern or grain.** A component can hold very little and still be a clear picture. In an eight-band PlanetScope image the visible bands mostly repeat each other, so the first component can hold nine tenths of the differences and the second, with what near-infrared adds, only a twentieth. Findspot therefore measures how much of each component is pattern on the ground and how much is grain, by comparing pixels two apart, and suggests looking at every one that shows more pattern than grain.
- **From there to a band mix.** Mix your own bands offers the three bands that count most in the first three components.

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

## Seasonal change, and how far to trust it

Marks in crops may show for a few weeks in a dry summer and then be gone. Seasonal change reads the same place on many dates, follows one score such as plant health at every pixel, and picks out the places that stood out from the ground beside them for a while. Click any place to see its whole season as a curve, and click the ground beside it to compare the two. Where such a map is mostly speckle, Findspot says so.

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
