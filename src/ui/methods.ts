import type { MethodId } from '../core/types';

export interface MethodText {
  name: string;
  technical: string;
  question: string;
  /** Captions under the three parts of the picture. */
  steps: [string, string, string];
  what: string;
  goodFor: string[];
  misleads: string[];
  needs: string;
  run: string;
  sources: { label: string; url: string }[];
}

export const METHODS: Record<MethodId, MethodText> = {
  highlight: {
    name: 'Highlight',
    technical: 'band indices and principal components',
    question: 'Can I make faint features stand out?',
    steps: ['Your image', 'Each pixel gets a score', 'High scores stand out'],
    what: 'Highlight compares how strongly each pixel reflects different kinds of light, including some your eyes cannot see. It turns that into one score and colours the map by it.',
    goodFor: ['Bringing out plants, water or bare soil', 'Crop marks and other small differences', 'A quick first look'],
    misleads: ['A high score shows what the ground reflects, not what caused it.', 'Season, recent rain and shadows all change the score.'],
    needs: 'Nothing from you. Just choose what to highlight.',
    run: 'Highlight it',
    sources: [
      { label: 'Tucker 1979, on plant scores', url: 'https://doi.org/10.1016/0034-4257(79)90013-0' },
      { label: 'Agapiou and others 2013, on finding buried sites', url: 'https://doi.org/10.3390/rs5126560' },
    ],
  },
  group: {
    name: 'Group',
    technical: 'k-means clustering',
    question: 'What kinds of ground are here?',
    steps: ['Your image', 'Similar pixels gather', 'One colour per group'],
    what: 'Group sorts every pixel into a few piles of lookalikes. It does not know what the piles are. You decide that afterwards by looking at them.',
    goodFor: ['Getting to know an area you have not seen before', 'Seeing which kinds of ground the image can tell apart', 'Planning classes for Teach'],
    misleads: ['Different things that reflect light alike end up together, such as pale soil and rooftops.', 'It always makes the number of groups you ask for, even if fewer or more would be natural.'],
    needs: 'Only the number of groups. Six is a sensible start.',
    run: 'Sort into groups',
    sources: [
      { label: 'Lloyd 1982, k-means', url: 'https://doi.org/10.1109/TIT.1982.1056489' },
      { label: 'Arthur and Vassilvitskii 2007, better starting points', url: 'https://dl.acm.org/doi/10.5555/1283383.1283494' },
    ],
  },
  teach: {
    name: 'Teach',
    technical: 'random forest classification',
    question: 'Can I map land cover?',
    steps: ['You click examples', 'Many small trees vote', 'A map, with doubts marked'],
    what: 'You name the classes you want and click a few examples of each. Many small decision trees learn from them, then vote on every other pixel. Places unlike your examples are striped, so you know where not to trust the map.',
    goodFor: ['Land cover maps with your own classes', 'Finding more of something you can already recognise', 'Results you need to report, because it tests itself'],
    misleads: ['It can only choose between classes you taught. Forget water, and water will be called something else.', 'Examples from one corner may not suit the rest of the area.'],
    needs: 'At least two classes with 5 examples each. 20 or more, spread out, is much better.',
    run: 'Make the map',
    sources: [
      { label: 'Breiman 2001, random forests', url: 'https://doi.org/10.1023/A:1010933404324' },
      { label: 'Belgiu and Drăguţ 2016, random forests in remote sensing', url: 'https://doi.org/10.1016/j.isprsjprs.2016.01.011' },
      { label: 'Haralick and others 1973, on texture', url: 'https://doi.org/10.1109/TSMC.1973.4309314' },
      { label: 'Meyer and Pebesma 2021, marking where a map is unreliable', url: 'https://doi.org/10.1111/2041-210X.13650' },
    ],
  },
  compare: {
    name: 'Compare',
    technical: 'index differencing',
    question: 'What has changed?',
    steps: ['One date', 'Another date', 'Only the difference'],
    what: 'Compare gives both dates the same score, such as plant health, and subtracts one from the other. Places that hardly moved fade away, and real changes stay.',
    goodFor: ['Clearance, digging, building and burning', 'Floods and drying', 'Marks that show in one season only'],
    misleads: ['Different seasons look like change. Dates from the same time of year work best.', 'Harvests, haze and shadows can look like change too.'],
    needs: 'A second image of the same place, from the same kind of satellite.',
    run: 'Compare the dates',
    sources: [{ label: 'Singh 1989, review of change detection', url: 'https://doi.org/10.1080/01431168908903939' }],
  },
  shapes: {
    name: 'Shapes',
    technical: 'superpixels and region merging',
    question: 'Is anything here a regular shape?',
    steps: ['Your image', 'Lookalike neighbours join', 'Regular shapes light up'],
    what: 'Shapes joins neighbouring pixels that look alike until the image is made of whole pieces, such as ponds, fields and clearings. Then it measures the form of each piece, so you can light up the ones that are rectangular, round, or long and thin.',
    goodFor: ['Enclosures, moats, ponds and straight banks', 'Things you know by their form more than by their colour', 'Outlines to open in QGIS'],
    misleads: ['Fields, roads and buildings are regular too, so a match is a lead and not proof.', 'A feature broken up by trees or shadow can join its surroundings and be missed.'],
    needs: 'Nothing from you. Once the shapes appear, you can change their size and pick out a form, and the map follows as you go.',
    run: 'Find the shapes',
    sources: [
      { label: 'Achanta and Süsstrunk 2017, small even pieces', url: 'https://openaccess.thecvf.com/content_cvpr_2017/html/Achanta_Superpixels_and_Polygons_CVPR_2017_paper.html' },
      { label: 'Beaulieu and Goldberg 1989, joining step by step', url: 'https://doi.org/10.1109/34.16711' },
      { label: 'Koepfler and others 1994, which neighbours to join first', url: 'https://doi.org/10.1137/0731015' },
    ],
  },
  outline: {
    name: 'Outline',
    technical: 'Segment Anything, a deep learning model',
    question: 'Where exactly is the edge of this feature?',
    steps: ['You draw a box', 'A vision model finds the edge', 'You click to correct it'],
    what: 'You drag a box around something you can see, such as a moat, a mound or a field. A vision model that has learned from 11 million photos traces its edge. Where the edge is wrong you click, and it tries again.',
    goodFor: ['Measuring a feature you have already found', 'Moats, ponds, enclosures and fields with an edge you can see', 'Outlines to open in QGIS'],
    misleads: ['It learned from everyday photos and not from archaeology, so it may follow a crop edge or a shadow instead of the feature.', 'It always draws something, even where there is nothing.', 'Thin, winding banks defeat it. In our tests it could not trace Serpent Mound in Ohio.'],
    needs: 'A box from you for each feature, and usually two or three clicks to correct it. It does not search the image for you.',
    run: 'Start outlining',
    sources: [
      { label: 'Zhang and others 2023, MobileSAM, the model used here', url: 'https://arxiv.org/abs/2306.14289' },
      { label: 'Kirillov and others 2023, Segment Anything', url: 'https://arxiv.org/abs/2304.02643' },
      { label: 'Osco and others 2023, Segment Anything in remote sensing', url: 'https://arxiv.org/abs/2306.16623' },
    ],
  },
  alike: {
    name: 'Find alike',
    technical: 'similarity search with a deep learning model',
    question: 'Where else is there something like this?',
    steps: ['You mark an example', 'A vision model describes every place', 'The most alike are listed'],
    what: 'You draw a box around something you know, such as a mound or a pond. A vision model describes how every part of the image looks, and Findspot lists the places that look most like yours. You say which are right, and it looks again.',
    goodFor: ['Mounds, tombs, ponds and other things that occur many times in one area', 'A first list of places to check by eye', 'A second look for ones you may have overlooked'],
    misleads: ['It goes by looks alone, so a modern pond can pass for an old one.', 'What you can hardly see in the picture, it can hardly see either. In our tests it missed nearly all the low mounds at Cahokia.', 'A place that is not on the list may still be there.'],
    needs: 'One clear example with a box close around it. After that, your answers: a Yes or No for each place it suggests.',
    run: 'Find others',
    sources: [
      { label: 'Maninis and others 2025, TIPS, the model used here', url: 'https://arxiv.org/abs/2410.16512' },
      { label: 'Guo and others 2025, the same kind of search for sites in the Andes', url: 'https://arxiv.org/abs/2504.20303' },
      { label: 'Manning and others 2008, learning from right and wrong answers', url: 'https://nlp.stanford.edu/IR-book/html/htmledition/the-rocchio71-algorithm-1.html' },
    ],
  },
};
