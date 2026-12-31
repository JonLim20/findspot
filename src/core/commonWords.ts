/** Words whose readings were made beforehand with the largest word reader, so that they work best and need no further download. */
const LIST = `
mound, burial mound, grass mound, barrow, cairn, earthwork, enclosure, ditch, bank, embankment, rampart, wall, stone wall, ruins, ruined building, archaeological site, temple, pyramid, tomb, moat, castle, fort, fortress, tower, monument, stone circle, amphitheatre, theatre, aqueduct, terrace, terraced field, excavation, trench, pit, hole, crater, quarry, mine, spoil heap, rubble, foundation, column, statue, stone, rock, boulder, cemetery, graveyard, grave, church, mosque, palace, settlement, village, town, city, hut, tent, camp, courtyard, plaza, stairs, gate,
building, house, roof, red roof, white roof, blue roof, metal roof, shed, barn, farm, farmhouse, greenhouse, warehouse, factory, skyscraper, apartment building, school, hospital, stadium, swimming pool, tennis court, basketball court, football field, soccer field, baseball field, golf course, running track, playground, park, garden, fence, hedge, solar panel, wind turbine, chimney, storage tank, silo, water tower, power line, pylon, antenna, container, shipping container, construction site, crane, landfill, scrapyard,
road, dirt road, path, track, trail, footpath, highway, motorway, street, crossroads, intersection, roundabout, bridge, railway, railway track, train station, tunnel, parking lot, runway, airport, airplane, helicopter, helipad, car, truck, bus, van, train, boat, ship, sailboat, ferry, vehicle, tractor, bicycle,
water, river, stream, canal, irrigation canal, lake, pond, reservoir, dam, weir, spring, well, waterfall, wetland, marsh, swamp, sea, ocean, beach, coast, coastline, island, islet, wooded island, sandbar, sand bank, reef, bay, harbor, port, dock, pier, jetty, breakwater, lagoon, estuary, delta, oxbow lake, dry river bed, river bed, gully, flood, fish pond, salt pan, rice paddy,
tree, trees, single tree, palm tree, bush, shrub, forest, woodland, clearing, tree line, row of trees, orchard, vineyard, olive grove, plantation, grass, meadow, lawn, field, crop field, green field, brown field, bare field, ploughed field, bare soil, pasture, crop, crop mark, hay bale, field boundary, irrigated field, circular field, circle, center pivot irrigation, dead tree, fallen tree, burnt area, burn scar,
hill, mountain, ridge, valley, cliff, slope, rock outcrop, volcano, cave, sinkhole, sand dune, desert, sand, gravel, landslide, scree, glacier, snow, ice, cloud, shadow, smoke, fire, salt flat, mudflat,
square, rectangle, triangle, line, ring, oval, dark circle, white circle, green circle, round shape, dark spot, white spot, bright spot, dark patch, green patch, brown patch, stripe, straight line, curved line,
person, animal, cow, sheep, horse, camel, elephant, flock of birds, whale, animal pen, corral, livestock pen
`;

export const COMMON_WORDS: string[] = [...new Set(LIST.split(',').map((w) => w.trim()))].filter(Boolean).sort();

/** The ones to try first, because they did well in tests or answer a common question. */
export const FIRST_WORDS = ['mound', 'building', 'road', 'pond', 'tree', 'circle'];
