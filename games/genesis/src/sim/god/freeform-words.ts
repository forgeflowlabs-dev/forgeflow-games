// Words spelled right that no power knows (stage 1): a sentence nobody can read is tried again with the nearest known word
// for one spelled wrong (freeform.ts misspelled), and these are never taken for a slip ("bury the dead" is not "burn the dead").
export const RIGHT_WORDS: ReadonlySet<string> = new Set((
  'abandoned abort adapt added advanced afraid again alias alive all alley also although always and angry animates answer answered answers any anyone anything anywhere apex applies apply ' +
  'arc arcs area arm arms array arrays arson artefact artefacts ask asked asking asks atmospheric attach attacked attacker aura auras aware baby bait bake bakes bald banded banding banned ' +
  'bar bare barely barn barrel barrels bars base bases bash basic basis bathe beam beams bear beard bearing bears beat beats beautiful beauty became because been beep beeps beg began ' +
  'begged begs begun behind being believe believed believer believers believes bell belly belong belongs below belt bench benches bend beside bests beta better between beyond bias biases ' +
  'bills bin bins bite bits blade blah blame blank bleed blending blessing blind bloat blob blobs blockers blocky blog bloody bloom blown bluer blur board boards boast body bold bond bonds ' +
  'bone bones bonus bonuses boo boom boon boons boost boosts boot boots bore borne boss bosses both bother bots bottle bought bound bounties bout bouts bowl boxes boy boys braces brackets ' +
  'brain brand brass brave breach breaches bread breaking breath breathe bridge bright brighter brightest bring brings broke broken brother brought brow brun bugs build builder builds ' +
  'built bulb bulk bump bumps buried buries burned burns burnt bury burying bus buses bust busy but buy buys buzz byte cable call caller calls calmly came camp candle cannot canon capacity ' +
  'captures car caravans card cards care careful cares carries carry carrying cars carve carves case cases cash cattle caught caused cave celebrate cell cells central chain chains chance ' +
  'changed charged charger charging chase chased chat cheap cheat check cheer cheers chest child chime chin chip choke choose choosing choppy chore chose chunk chunking churn cinder cite ' +
  'citing city claim claims clarity clash class claude clause claw claws clay clean cleans clearer clearest clever click clicks climb climbed clock clocks clod clone closed closure clothes ' +
  'cloud coarse coast coat code codes col cold collar collider comfort coming comma commander commas comment comments commit common community compares compose composes compositor compress ' +
  'compresses concretely cone cones conservative continued converge converted cook cooks cooling copy coral core cores corner cos cost count country coupled coupling courage course courses ' +
  'court cousin cover covers crate crates crawl crawling created creating credited creep crew crews cries critter crops cross crowd crown cruel cruelty cruise crush cry crying cube cues ' +
  'culled curb curious curl cursed curvature curve curved cut cuts daily damp dance danger dare dared dares dark darkened darker darkness dash data dated daughter daughters dead deal dear ' +
  'death debt decide deck decks declared deed deep defence defer degree deletion delivered delivery demo dense depth derive desert deserve desk destroy destroyed detonate deviation dial ' +
  'did die died dies dig digs dimmed ding dinner dirt dirty disc discipline discovered discovery dishes disk dissolves disturb dive divided divine does dog dogs dominate don done door dots ' +
  'doubt dove drag dragging draining drank drape drawn dread dream dreams drew drifted drink drinks drip driven driver drives drone droop drop drops drove drown drum dry drying dual duel ' +
  'dull dust duty each eager early earn earned ears earth ease eases east easy eat eaten eats edge egg eggs either elder elders eliminated ellipse empty encountered end ended ends enemies ' +
  'enemy engineer enjoy enjoys enough equal eras erased escape escaped even evening event ever everything evict eviction evil exactly exclusion excuse executed execution exist exit ' +
  'expansion expect explained external extraction eyes face fact factor factors fade faded failed failing faint fair faith faithful fake fall fallen falls false families family famous fans ' +
  'farm farmer farmers farther fast fat father fault favor favour feared feast feather feathered feature features fed fee feed feeds feel feeling feels feet felt fence fewer field fields ' +
  'fifth fight fighting fights figure file filed files filled filling film finally find finds fine finer finger finishes finishing first fist fits fixed fixes fixing flag flair flared ' +
  'flash flashing flat flattened flatter flattest flavor flaw fled flee fleeing flesh flex flick flies floaters flooded floor floors flourish flower flowing flung flyers flying foes fold ' +
  'folder folds followed font fool foolish fools foot forage force forces forearm forearms foretold forever forget forgive forgiven forgot form formatting fort forwarded fought found ' +
  'founded fourth frame framing framings free freed freeform frees freezes fresh friend friends frighten frightened frightens fringe froze full fully fund furthest fuse gain gains gait ' +
  'game gamma gaps gated gathered gave gear generate generated generates generating gentle gently ghost giant girl given gives glad glare glaze globally glory glossy glow glows glue goal ' +
  'goals goes going gone goods gore grabbing grace grad grand grant granted grass grate grateful grates grave graze greet grep grew grief grieve grind grit groan groove ground grounded ' +
  'grounding group growl grown grunt guard guards guess guest guide guilty gulls gutter guys habit had hair hairline half hall halo hand handed handling hands handy hang happy harbor hard ' +
  'harder hardest hardly harm harmed harming harms harsh has hash haste hat hate hated haul haven head headed header heading headings headline heal healed heals health heap heaps hear ' +
  'heard hearing heart hearts heaviest heavy heed heir held hello helped helps hemi her hero heroes hers hid hidden hide hides high hill him hinge hint hips hire his hiss hit hits hoard ' +
  'hold holds holy honest honor honoured hood hop hope hoped hops host hour hourly hours house housed how hues hug hugely hugs hull hulls human humble hung hunger hungry hunk hunt hunter ' +
  'hunters hunts hurry hurt hurts husband hype icon icons idea ideal idle idles influence inject injects inserts inside inspired instance instead intensity intent interact intercept ' +
  'interest internal interpret intersect intro introduced invented invert invite its jealous jingle join joined joint joke journey judge juggle juggles just keep keeper kept killed kind ' +
  'king kiss kitchen knee kneeling knew knob knock knot know known knows lack ladder lags laid lamb lamp land landed lands lane lanes lash last late lately later latter laugh laughed ' +
  'launched launcher layer lazy lead leads leaf leak leaks leaning leap learn learned lease leases leash least leave leaver leaves left legs lend lesser lesson letter letters lever license ' +
  'licenses lie lied lies life lift lifted lighting lights likes limb limitation line lines list listen little live lived lives loaded loader loaf loaves lobby lobe lock locks loft log ' +
  'logo lon lone lonely long longer looked looks loop looser loot lord lose loser loses loss losses lost lot loud louder love loved lovely loves loving low loyal lucky luma lunge lying ' +
  'machine machinery machines made magnet mail main maintain making male man mana many maps march marches marching marked marker markers married marry mask masks master mastery materially ' +
  'math mathematical maths mats matte maybe maze meal mean meaning means meant measures meet meets melt melts men mended menu menus mercy merged mesh mess message meta meter meters metric ' +
  'mic middle mighty mild milky min mind mined mini minus minute miracle miss misses mixes mixing moat model moment momentum mono month mood moods moot morning most mostly mother mount ' +
  'mounts mourn mouth mouths move moved movement mover moves much muddy multiple murder mushroom music must mutate muted myself name named names narrow narrowed narrower naturally nearby ' +
  'nearer needed needs neighbour neighbours neither neon nest neutral new newer next nice nobody node noise noisy non none nor normally note nothing notice off offer offers often old once ' +
  'ones only onto open opens order orders other ours out outer outside oval own owns pace paced pacing packet pads page pages paging paid pain painful painting pale pane pans park parks ' +
  'parry parse parses parsing part parties party pass passes past paste patch path paths patient paused pausing paying pays peace peaceful peek peer peers perhaps perk perks permanent ' +
  'persona personal personas phase phases phone phones photo phrase physical piece pier piers pile piles pill pillar pills pinch ping pings pipe pipes pips pity place placed places plain ' +
  'plan plank plans planters planting plate play played player players plays please pleased pleases pleasing plenty plinth plots plugs plus pods point pointing pois poise poke pokes police ' +
  'polish poll polls poly pool pools poor pops populated port ports pose poses posing posture pound pour pours praise pray prayed prays prefer premise presence presented preserved ' +
  'preserves preset pretend pretty prevent prevents prey price pride print prior processing programme prohibited project projects promise promised promises proof prose protect protected ' +
  'proud prove proved provided pull pulls pulse pulses punchy punish punished pure push pushing put quarrel quarrels queen queens query querying quick quiet quietly quit quite quote race ' +
  'races racing rack radii radius rage ragged raid raids railing raised raising rally rams ran ranged rare rate rating ratio ratios rays reach reached reaches reacting read reading reads ' +
  'ready real really reason reasons rebind rebinding recompile reconciled redo reduced refit refuse refusing regard regret rejoice relation relay released relief relocated rely remaining ' +
  'remember remind remote removed removes renamed repeat replace replay replicate reply resizing rest restarted resting restored restrained restyle resumed returned reuse reuses reusing ' +
  'revealed reverb reverse reversed reverses revert reverted revision reward rewarded rewritten rewrote rich ride rider rides ridged rigged right rime ring riot ripe rise risen rises risk ' +
  'risks road roam roar roars rob robbed robe robes role roll rolls roof roofs room rooms roots rotating rotational rotten rough rougher rounded route routes rows ruff ruin ruins rule ' +
  'ruled ruler rules run rune rung running rush rushes rust sad sadly safe said same sampling sane sang sank saplings sat save saved saves saw say says scale scales scan scar scare scared ' +
  'scares scarf scaring scary scattered scold scope scored scorer scouting scream scrolling seam seams searching seasonal seat seats secret sections security seeded seek seeking seeks seem ' +
  'seems seen sell sells send sends sense sent servant serve session sessions settle settled setup shade shading shaft shake shallow shame shape shapes shard shards share shared sharp she ' +
  'shear shed sheen shelf shelter sheltering shelving shepherd shim shimmer shims shin shine shines ship shipping ships shock shoot shooter shooters shop shops shore short shorten shortest ' +
  'shot shots shoulder shoulders shout shove showed showing shown shrank shrug shrunk shut sick sickness side sides sight silence silent sill silly silt simple sin sine sing sins sister ' +
  'sit site sits situation situations sixth size sizes skew skid skill skin skylight slab slack slag slam slash slate slates sleep sleeps sleepy slept slew slick slid slider slightly slim ' +
  'sliver slog slope slopes slot slots slow slowed slowly smallest smart smear smears smell smells smile smiled smoke smooth smoothed smoother smoothing smoothly snapping soak soft soften ' +
  'softer sold soldier soldiers sole solo solver someone somewhere son song sons soon sorrow sorry sort sought soul souls sound sounds sourced spaced span spans spare spared spark sparse ' +
  'speak specials specifies speck sped speech spelling spend spill spine spire spirit spirits spit splat splats splatter splay split spoil spoke spot spray sprays spread sprint sprite spun ' +
  'squad stab stack stacking stacks stage staggers stains stair stairs stale staleness stall stalling stalls stamped stamping stand stare starting starve starved starving stash stated stay ' +
  'staying stays steady steal steals steep stem stepped stereo sticky still stingers stock stole stolen stomp stone stones stood store stored stories storing storm story stove strand ' +
  'stranded strands strange stranger strangers straw stray streak streamed street strength stride strike striker string stripe strobe strong strongest strongly struggle stuck studio stuff ' +
  'stump stun stuns stutter style styles submerged subset such suffer suffered suffering suffers suffice suite summary summed sunk sure survives survivor suspended swam swap swapping swaps ' +
  'swatch sweep sweet swell swells swift swim swing swipe swore sync system table tables tactical tail tails taken taking talk tall tally tank tape taste teach teacher team tear tears tech ' +
  'teleported tell temper template templates tend tense tenth terrain terrible tester than thank thanks theme then these thick thief thieves thigh thin think thinks thinning thirsty thorn ' +
  'those though thought threat threw throat throne thrown thrust thud thus tide tied tier tiers ties tile tiled timed timer timers timing tint tints tiny tips tired today together told ' +
  'toll tomb tomorrow tone tongue tonight took tool toon tops torn touch touches touching touchy tough toward towards trace tracking trade traded traders training transition travel ' +
  'treasure treat treats tremble tried tries triggers trouble trough truck true trust truth try trying tubes tune tunes tuning turf turn turns tween twice twin twins twist ugly unhappy ' +
  'unit units unless untie until unto upon used useful using usual vain val value valve vanished vary vast vegetation verb very vest vice village villages violate virtue visit voice volley ' +
  'vow wade wage waist wait waiter waiting waits wake wakes walk walked wall walls wander wanted warm warmed warming warms warn warning warnings warns warp warrior warriors was wash washes ' +
  'wasted watch watches way weak weaken weapon wear wearing weary weathered weave wedding week weep weeps weighted welcome welds well went wept were whether while whip whisper who whole ' +
  'wholly whom whose why wicked wide widen wider width wife wild wildlife win window windows wing winner wins wiped wired wisdom wise wish wished withdrawn wither within without witness ' +
  'woke woman women wonder wonderful wood word wording words worker workers works worn worries worry worship worst worth wound wounds wraith wrap write wrong wrote year yell yellow ' +
  'yesterday yet yield young youth'
).split(' '));
