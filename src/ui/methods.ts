import type { Reading } from '../core/papers';
import type { Learner, MethodId } from '../core/types';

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
  papers: Reading[];
  /** Papers behind the finer steps, shown with what is calculated. */
  finer: Reading[];
}

/** Highlight explains itself in other words while the strongest patterns are chosen. */
export const PATTERNS: Pick<MethodText, 'steps' | 'what' | 'papers' | 'finer' | 'run'> = {
  steps: ['Bands repeat each other', 'Sorted by how much they show', 'The strongest, by itself'],
  what: 'Bands mostly show the same thing over and over. This mixes them into new pictures, called components, that no longer repeat each other. The first shows the biggest differences in the image, whatever they are, and each one after it shows less. You then look at the strongest by itself, beside a table that says what each one is made of.',
  papers: [{ id: 'jolliffe', on: 'how principal components work' }, { id: 'penaVillasenin', on: 'crop marks that components brought out' }],
  finer: [{ id: 'eklundh', on: 'why the bands are put on a common scale first' }],
  run: 'Find the strongest patterns',
};

/** Teach explains itself in the words of the way of learning that is chosen. */
export const LEARNERS: Record<Learner, Pick<MethodText, 'technical' | 'steps' | 'what' | 'papers' | 'finer'>> = {
  forest: {
    technical: 'random forest classification',
    steps: ['You click examples', 'Many small trees vote', 'A map, with doubts marked'],
    what: 'You name the classes you want and click a few examples of each. Many small decision trees learn from them, then vote on every other pixel. Places unlike your examples are striped, so you know where not to trust the map.',
    papers: [{ id: 'breiman', on: 'the method itself' }, { id: 'belgiu', on: 'how it does on satellite images' }, { id: 'orengoMounds', on: 'finding ancient mounds with it' }],
    finer: [
      { id: 'probst', on: 'how many trees are enough' },
      { id: 'rolf', on: 'texture from snippets of the image itself' },
      { id: 'haralick', on: 'the older way to measure texture' },
      { id: 'meyer', on: 'marking where a map is unreliable' },
      { id: 'huang', on: 'ways to tidy up a finished map, compared' },
      { id: 'olofsson', on: 'reporting how accurate a map is' },
    ],
  },
  svm: {
    technical: 'support vector machine classification',
    steps: ['You click examples', 'The widest gap is found', 'A map, with doubts marked'],
    what: 'You name the classes you want and click a few examples of each. Between every two classes it finds the border that leaves the widest gap to the examples on both sides. The border may curve, and only the examples nearest to it decide where it runs. Each pixel then takes the class on its side. Places unlike your examples are striped, so you know where not to trust the map.',
    papers: [{ id: 'cortes', on: 'the method itself' }, { id: 'mountrakis', on: 'how it does on satellite images' }, { id: 'thabeng', on: 'finding old farming settlements with it, beside a random forest' }],
    finer: [
      { id: 'fan', on: 'how the border is found' },
      { id: 'hsu', on: 'choosing C and gamma, step by step' },
      { id: 'varma', on: 'testing it fairly when tests also choose its settings' },
      { id: 'lin', on: 'turning distance from the border into a chance' },
      { id: 'price', on: 'joining the chances of several classes' },
      { id: 'guyon', on: 'judging what it relied on' },
      { id: 'rolf', on: 'texture from snippets of the image itself' },
      { id: 'haralick', on: 'the older way to measure texture' },
      { id: 'meyer', on: 'marking where a map is unreliable' },
      { id: 'huang', on: 'ways to tidy up a finished map, compared' },
      { id: 'olofsson', on: 'reporting how accurate a map is' },
    ],
  },
};

export const METHODS: Record<MethodId, MethodText> = {
  highlight: {
    name: 'Highlight',
    technical: 'band indices and principal components',
    question: 'Can I make faint features stand out?',
    steps: ['Your image', 'Each pixel gets a score', 'High scores stand out'],
    what: 'Highlight compares how strongly each pixel reflects different kinds of light, including some your eyes cannot see. It turns that into one score for each pixel and colours the map by it.',
    goodFor: ['Bringing out plants, water or bare soil', 'Crop marks and other small differences', 'Hills, where most indices even out much of the light and shade of slopes', 'A quick first look'],
    misleads: ['A high score shows what the ground reflects, not what caused it.', 'Season, recent rain and shadows all change the score.'],
    needs: 'Nothing. Just choose what to highlight.',
    run: 'Highlight it',
    papers: [{ id: 'agapiou', on: 'indices made to find buried sites' }, { id: 'lasaponara', on: 'crop marks brought out in satellite pictures' }],
    finer: [{ id: 'montero', on: 'a catalogue of indices, with the formula and the source of each' }],
  },
  group: {
    name: 'Group',
    technical: 'k-means clustering',
    question: 'What kinds of ground are here?',
    steps: ['Your image', 'Similar pixels gather', 'One colour per group'],
    what: 'Group sorts every pixel into a few piles of lookalikes. Bands that repeat each other count for less, so that brightness alone does not decide. It does not know what the piles are. You decide that afterwards by looking at them.',
    goodFor: ['Getting to know an area you have not seen before', 'Seeing which kinds of ground the image can tell apart', 'Planning classes for Teach'],
    misleads: ['Different things that reflect light alike end up together, such as pale soil and rooftops.', 'It always makes the number of groups you ask for, even if fewer or more would be natural.'],
    needs: 'Only a number of groups. Six is a sensible start.',
    run: 'Sort into groups',
    papers: [{ id: 'lloyd', on: 'the method itself' }, { id: 'jain', on: 'what grouping can and cannot tell you' }],
    finer: [{ id: 'arthur', on: 'choosing good starting points' }, { id: 'jolliffe', on: 'finding what bands have in common' }, { id: 'huang', on: 'ways to tidy up a finished map, compared' }],
  },
  teach: {
    name: 'Teach',
    ...LEARNERS.forest,
    technical: 'random forest or support vector machine',
    question: 'Can I map land cover?',
    goodFor: ['Land cover maps with your own classes', 'Finding more of something you can already recognise', 'Results you need to report, because it tests itself'],
    misleads: ['It can only choose between classes you taught. Forget water, and water will be called something else.', 'Examples from one corner may not suit the rest of the area.'],
    needs: 'At least two classes with 5 examples each. 20 or more, spread out, is much better.',
    run: 'Make the map',
  },
  compare: {
    name: 'Compare',
    technical: 'index differencing',
    question: 'What has changed?',
    steps: ['One date', 'Another date', 'Only the difference'],
    what: 'Compare works out the same index for both dates, such as plant health, and subtracts one from the other. Places that hardly moved fade away, and real changes stay.',
    goodFor: ['Clearance, digging, building and burning', 'Floods and drying', 'Marks that show in one season only'],
    misleads: ['Different seasons look like change. Dates from the same time of year work best.', 'Harvests, haze and shadows can look like change too.'],
    needs: 'A second image of the same place, from the same kind of satellite.',
    run: 'Compare the dates',
    papers: [{ id: 'singh', on: 'the ways to find change, side by side' }, { id: 'casana', on: 'damage to ancient sites seen from space' }],
    finer: [{ id: 'rousseeuw', on: 'measuring scatter without being fooled by a few big changes' }, { id: 'schott', on: 'taking off what differs between two dates everywhere' }, { id: 'huang', on: 'ways to tidy up a finished map, compared' }],
  },
  season: {
    name: 'Seasonal change',
    technical: 'time series analysis',
    question: 'What shows for only part of the year?',
    steps: ['The same place, many dates', 'A curve for every pixel', 'What stood out for a while'],
    what: 'This method reads the same place on many dates and follows one index, such as plant health, at every pixel. A mark in crops may show for three weeks and then be gone. So it looks for places that stood out from the ground around them for a while and looked ordinary the rest of the time.',
    goodFor: ['Crop marks that show for only a few weeks', 'Telling a lasting mark from a one-day accident', 'Finding the best date to look at, or to fly a drone', 'Seeing which fields hold the same crop, and when they are bare', 'Seeing how much each place changed, when it peaked, and the whole curve of any place you click'],
    misleads: ['Field edges, tracks and mown strips also come and go. A lit place is a lead, not a find.', 'It needs clear days. A long cloudy spell can hide a mark completely.', 'Marks narrower than a pixel are faint in any date, and stay faint here.'],
    needs: 'At least 4 dates, and better 20 or more. Findspot finds them for you, or you add several of your own images.',
    run: 'Follow the season',
    papers: [{ id: 'agapiouSeason', on: 'how short the best time for crop marks is' }, { id: 'abate', on: 'buried sites in three years of Sentinel-2 images' }, { id: 'agapiouPhenology', on: 'yearly curves over a buried fort' }],
    finer: [
      { id: 'hesse', on: 'the same first step for heights: taking off the wide forms, so that small ones show' },
      { id: 'rousseeuw', on: 'measuring scatter without being fooled by a few odd dates' },
      { id: 'zhuForest', on: 'why several dates in a row make a change believable' },
      { id: 'eilers', on: 'the smooth curve' },
      { id: 'timesat', on: 'reading seasons from such curves' },
      { id: 'zhu', on: 'finding missed cloud by comparing dates' },
    ],
  },
  shapes: {
    name: 'Shapes',
    technical: 'superpixels and region merging',
    question: 'Is anything here a regular shape?',
    steps: ['Your image', 'Lookalike neighbours join', 'Regular shapes light up'],
    what: 'Shapes joins neighbouring pixels that look alike until the image is made of whole pieces, such as ponds, fields and clearings. Then it measures the form of each piece, so you can light up the ones that are rectangular, round, or long and thin.',
    goodFor: ['Enclosures, moats, ponds and straight banks', 'Things you know by their form more than by their colour', 'Outlines to open in QGIS'],
    misleads: ['Fields, roads and buildings are regular too, so a match is a lead and not proof.', 'A feature broken up by trees or shadow can join its surroundings and be missed.'],
    needs: 'Nothing. Once the shapes appear, you can change their size and pick out a form, and the map follows as you go.',
    run: 'Find the shapes',
    papers: [{ id: 'achanta', on: 'cutting an image into small even pieces' }, { id: 'beaulieu', on: 'joining them step by step' }, { id: 'trier', on: 'finding round ancient features in fields' }, { id: 'zingman', on: 'finding ruined rectangular enclosures in the Alps' }],
    finer: [{ id: 'koepfler', on: 'which neighbours to join first' }, { id: 'rosin', on: 'measuring how rectangular a shape is' }, { id: 'zunic', on: 'measuring how round it is' }, { id: 'stojmenovic', on: 'measuring how long and thin it is' }],
  },
  outline: {
    name: 'Outline',
    technical: 'Segment Anything, a deep learning model',
    question: 'Where exactly is the edge of this feature?',
    steps: ['You draw a box', 'A vision model finds the edge', 'You click to correct it'],
    what: 'You drag a box around something you can see, such as a moat, a mound or a field. A vision model that has learned from 11 million photos traces its edge. Where the edge is wrong you click, and it tries again.',
    goodFor: ['Measuring a feature you have already found', 'Moats, ponds, enclosures and fields with an edge you can see', 'Outlines to open in QGIS'],
    misleads: ['It learned from everyday photos and not from archaeology, so it may follow a crop edge or a shadow instead of the feature.', 'It always draws something, even where there is nothing.', 'Thin, winding banks defeat it. In our tests it could not trace Serpent Mound in Ohio.'],
    needs: 'To draw a box around each feature, and usually to click two or three times to correct the edge. It does not search the image for you.',
    run: 'Start outlining',
    papers: [{ id: 'kirillov', on: 'the idea, and how such a model learns' }, { id: 'osco', on: 'how it does on satellite and aerial images' }],
    finer: [{ id: 'mobileSam', on: 'the smaller model used here' }, { id: 'jiSam', on: 'where such a model does well, and where it does not' }],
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
    papers: [{ id: 'maninis', on: 'the model used here' }, { id: 'guo', on: 'the same kind of search for sites in the Andes' }],
    finer: [{ id: 'manning', on: 'learning from right and wrong answers' }, { id: 'corley', on: 'how models that learned from ordinary photos do on satellite images' }],
  },
  named: {
    name: 'Find by name',
    technical: 'Segment Anything 3, a deep learning model',
    question: 'Can it find every one if I say what to look for?',
    steps: ['You type a word, or box one', 'A large vision model looks', 'Every match gets an outline'],
    what: 'You type a word for something you can see, such as “mound” or “pond”, or draw a box around one of them. A large vision model then looks for everything that fits, and traces the edge of each. It needs a graphics card and a large download, so read the note below before you run it.',
    goodFor: ['Things that occur many times and stand out from the ground', 'Outlines of all of them at once, to count and measure', 'Everyday things that have a common name, such as buildings, ponds and trees'],
    misleads: ['It learned words from ordinary photos. Most terms of archaeology mean little to it, so a boxed example is often better.', 'It goes by looks alone, so a grassy hump on a golf course can pass for a mound.', 'What is tiny or hardly stands out is missed. In our tests it all but failed on the low mounds at Cahokia and the pyramids at Saqqara.'],
    needs: 'A graphics card that your browser can use, a download of about 400 MB on the first run, and a word or one boxed example.',
    run: 'Find them',
    papers: [{ id: 'carion', on: 'the model used here' }, { id: 'dabaja', on: 'how it does on satellite and aerial images' }],
    finer: [{ id: 'zeng', on: 'the small word reader, for words that are not on the list' }, { id: 'kirillov', on: 'the first model of this family' }],
  },
  unusual: {
    name: 'Find unusual',
    technical: 'RX anomaly detection',
    question: 'What does not belong here?',
    steps: ['A place, and a ring around it', 'How far off is its mix of bands?', 'The oddest places light up'],
    what: 'You need not know what you are looking for. It goes to every place in the image and compares its mix of bands with the ground around it. Where the two are further apart than that ground ever varies, the place lights up.',
    goodFor: ['A first survey of an area nobody has looked at yet', 'Small things that stand alone, such as a building, a clearing, a spoil heap or a patch of other soil', 'Large areas, because it gives you a short list to check'],
    misleads: ['Unusual is not the same as important. Lone trees, vehicles and ponds are unusual too.', 'Something that covers more ground than the ring is its own surroundings, and stays dark.', 'It always finds something, because every image has a most unusual place.'],
    needs: 'Nothing. If you know roughly how big a thing you are after, say so, and it finds more of them.',
    run: 'Find what is unusual',
    papers: [{ id: 'reed', on: 'the method itself' }, { id: 'matteoli', on: 'its many versions, explained' }, { id: 'tilton', on: 'archaeological sites compared with rings of ground around them' }],
    finer: [{ id: 'changChiang', on: 'what is unlike its surroundings, and what is rare in the image' }, { id: 'liuChang', on: 'looking for several sizes at once' }],
  },
  material: {
    name: 'Find material',
    technical: 'matched filter and ACE',
    question: 'Where else is this material?',
    steps: ['You click the material', 'What sets it apart?', 'How much of it is where'],
    what: 'You click a few places where one material lies, such as slag, a pale soil or one kind of plant. Findspot works out which mix of bands sets it apart from everything else in the image, and scores every pixel by how much of it is there. That works even where it fills only part of a pixel.',
    goodFor: ['One material that matters to you, while the rest does not', 'Things smaller than a pixel, or thinly spread', 'Following a soil or a building stone beyond the site you know'],
    misleads: ['It goes by colour alone, in all bands. Anything else that reflects the same light scores just as high.', 'Shadow can pass for a dark material.', 'If the material covers much of the image, it is itself the usual ground, and then Teach does better.'],
    needs: 'To know one place where the material lies, and to click it. About five clicks, on different patches, are steadier.',
    run: 'Find this material',
    papers: [{ id: 'manolakis', on: 'the matched filter and its relatives' }, { id: 'sivitskis', on: 'finding ancient copper slag with a matched filter, and what it got wrong' }],
    finer: [{ id: 'kraut', on: 'the cosine estimator, ACE' }, { id: 'manolakisBest', on: 'why these two hold their own against newer methods' }],
  },
  unmix: {
    name: 'Unmix',
    technical: 'linear spectral unmixing',
    question: 'What is each pixel made of?',
    steps: ['A pixel sees a blend', 'Find the pure materials', 'Work back to the shares'],
    what: 'A pixel is often wider than what lies in it, so it blends plants, soil and water into one colour. Unmix finds the purest kinds of ground in the image and works out how much of each one it takes to make every pixel. You get a map of shares, such as 30% plants and 70% bare soil.',
    goodFor: ['Dry land, where thin plants and bare soil share every pixel', 'Coarse images, such as Landsat and Sentinel-2', 'Amounts, where the other methods give a yes or a no'],
    misleads: ['Something that never fills a whole pixel anywhere cannot be found as a pure material.', 'What is not on the list of materials is shared out among those that are.', 'Two materials that reflect nearly alike swap shares with each other.'],
    needs: 'Only a number of materials. Four is a sensible start: often two soils, plants, and water or shade.',
    run: 'Unmix the image',
    papers: [{ id: 'keshava', on: 'the idea and its limits' }, { id: 'small', on: 'soil, plants and dark ground as the corners of nearly every Sentinel-2 image' }],
    finer: [{ id: 'zortea', on: 'why to look for pure materials where the ground is even' }, { id: 'winter', on: 'finding the purest pixels' }, { id: 'heinz', on: 'working out shares that add up to one' }],
  },
};
