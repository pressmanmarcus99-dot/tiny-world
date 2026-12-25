export type CinemaShot = { title:string; action:string; dialogue:string; eye:[number,number,number]; target:[number,number,number] };
export const CINEMA_SEQUENCES:Record<string,CinemaShot[]> = {
  'claws':[
    {title:'THE TOWN',action:'A peaceful seaside town at golden hour; the water begins to tremble.',dialogue:'MARA: That sonar is driving something out of the reef.',eye:[0,-13,5],target:[0,1,1]},
    {title:'THE REVEAL',action:'A gigantic lobster rises beyond the pier as the townspeople scatter.',dialogue:'MAYOR BUBBLES: Is that… a lobster? FRANK: That is a very, very large lobster.',eye:[-8,-9,4],target:[0,0,1.4]},
    {title:'THE CHASE',action:'Captain Pinch surges through the surf while Mara races to shut down the sonar.',dialogue:'CAPTAIN PINCH: WE WANT OUR HOME BACK! MARA: Then help me save it!',eye:[8,-7,3],target:[0,0,1.2]},
    {title:'THE CHOICE',action:'The sonar falls silent. The tide settles around a newly protected reef.',dialogue:'MARA: We were never under attack. We just weren’t listening.',eye:[0,-8,8],target:[0,1,1]}
  ],
  'crustaceous-park':[
    {title:'OPENING DAY',action:'A spectacular dinosaur park prepares for its grand reopening.',dialogue:'REXFORD: Welcome to the greatest show on Earth!',eye:[0,-14,5],target:[0,1,1]},
    {title:'THE WALKOUT',action:'The dinosaurs leave their enclosures and march into the park plaza.',dialogue:'DINO DAN: They’re not going on stage. They’re going on strike.',eye:[-8,-9,4],target:[0,0,1.5]},
    {title:'THE STAMPEDE',action:'A towering dinosaur thunders past the gates as the crew scrambles to keep everyone safe.',dialogue:'DR. FOSS: Give them space! They’re frightened, not furious!',eye:[8,-7,3],target:[0,0,1.2]},
    {title:'A NEW HOME',action:'The gates open onto a vast green valley where the herd can roam freely.',dialogue:'REXFORD: Maybe the best attraction is letting them be dinosaurs.',eye:[0,-8,8],target:[0,1,1]}
  ],
  'lord-of-the-things':[
    {title:'AFTER HOURS',action:'A lonely warehouse stretches into darkness, packed with forgotten treasures.',dialogue:'EDDIE: I only opened one box. How much trouble can one box cause?',eye:[0,-13,5],target:[0,1,1]},
    {title:'THE AWAKENING',action:'Umbrellas unfold, socks bounce, and a lost remote floats above the shelves.',dialogue:'UMBRELLA: At last! Someone who can return us!',eye:[-8,-9,4],target:[0,0,1.5]},
    {title:'THE GREAT ESCAPE',action:'A stampede of enchanted objects races down the warehouse aisles.',dialogue:'EDDIE: Nobody panic! Especially the gnomes! GNOME: TOO LATE!',eye:[8,-7,3],target:[0,0,1.2]},
    {title:'FOUND',action:'Eddie opens the doors and the lost things find their way home.',dialogue:'EDDIE: Every lost thing deserves to be found.',eye:[0,-8,8],target:[0,1,1]}
  ],
  'spaceballs-lost-lunch':[
    {title:'THE LAST LUNCH',action:'A lonely sandwich glows inside a galaxy-wide vault.',dialogue:'CAPTAIN ZED: Crew, this is the most important delivery in history.',eye:[0,-14,5],target:[0,1,1]},
    {title:'THE CREW',action:'A tiny starship swings into view, pursued by Lord Spoon’s ridiculous armada.',dialogue:'BEEP: Probability of success: one percent. ZED: I like those odds!',eye:[-8,-9,4],target:[0,0,1.5]},
    {title:'LUNCH IN DANGER',action:'The ship spins through an asteroid field as the sandwich slips loose.',dialogue:'PRINCESS CRUMB: SAVE THE SANDWICH! BORK: I’M TRYING TO SAVE MYSELF!',eye:[8,-7,3],target:[0,0,1.2]},
    {title:'DELIVERY',action:'The crew lands the sandwich safely and the peace treaty is signed.',dialogue:'ZED: Nobody touch the last pickle. It’s diplomatic property.',eye:[0,-8,8],target:[0,1,1]}
  ],
  'revengers':[
    {title:'REALITY REVERSED',action:'A city skyline flickers as Professor Backwards turns the world upside down.',dialogue:'CAPTAIN DRAMATIC: At last, a crisis worthy of my entrance!',eye:[0,-14,5],target:[0,1,1]},
    {title:'THE TEAM',action:'Titan Tim, Volt Vera, and Invisi-Bill assemble with wildly unreliable powers.',dialogue:'TITAN TIM: I can move anything three inches left. VOLT VERA: That is… oddly useful.',eye:[-8,-9,4],target:[0,0,1.5]},
    {title:'THE MACHINE',action:'A reality engine erupts with energy as the heroes attack in coordinated chaos.',dialogue:'VOLT VERA: Tim, move the core! TIM: Three inches? VERA: MAKE IT COUNT!',eye:[8,-7,3],target:[0,0,1.2]},
    {title:'THE SAVE',action:'The machine powers down and the city snaps back into place.',dialogue:'INVISI-BILL: Did we win? CAPTAIN DRAMATIC: We did. Please applaud.',eye:[0,-8,8],target:[0,1,1]}
  ],
  'christmas-star':[
    {title:'THE FALLING STAR',action:'A bright star streaks across a snowy mountain sky and falls into the forest.',dialogue:'LILY: Noah, look! NOAH: It’s still glowing. We have to help it.',eye:[0,-14,5],target:[0,1,1]},
    {title:'THE PROMISE',action:'The siblings shelter the fading star as a blizzard sweeps over the trail.',dialogue:'GRANDPA ELIAS: Some lights need us to carry them for a while.',eye:[-8,-9,4],target:[0,0,1.5]},
    {title:'THE CLIMB',action:'Lily and Noah climb the icy ridge, shielding the star from the wind.',dialogue:'NOAH: I can’t feel my hands. LILY: Then hold on with your heart.',eye:[8,-7,3],target:[0,0,1.2]},
    {title:'CHRISTMAS MORNING',action:'The star returns to its pedestal and illuminates the valley below.',dialogue:'LILY: We didn’t save Christmas. We remembered what it means.',eye:[0,-8,8],target:[0,1,1]}
  ],
  'santas-last-delivery':[
    {title:'ONE LEFT',action:'Santa discovers one final present missing as the clock races toward midnight.',dialogue:'SANTA: One present left. I have never missed the last delivery.',eye:[0,-14,5],target:[0,1,1]},
    {title:'THE SEARCH',action:'Nib, Dash, and driver Jack launch a frantic search across the sleeping city.',dialogue:'NIB: I have a list! DASH: I have a nose! JACK: I have a van. Let’s go!',eye:[-8,-9,4],target:[0,0,1.5]},
    {title:'THE TRUTH',action:'The crew discovers the present is a keepsake meant for a boy named Oliver.',dialogue:'JACK: This isn’t just a present. It’s a memory he can hold.',eye:[8,-7,3],target:[0,0,1.2]},
    {title:'THE DELIVERY',action:'The gift arrives just before dawn, bringing Oliver a piece of his grandfather back.',dialogue:'SANTA: The most important gifts are the ones that remind us we’re loved.',eye:[0,-8,8],target:[0,1,1]}
  ],
  'operation-nightfall':[
    {title:'THE BLACKOUT',action:'An entire city loses communications as Agent Nova watches the skyline go dark.',dialogue:'NOVA: Every network went down at once. That is not an accident.',eye:[0,-14,5],target:[0,1,1]},
    {title:'THE INFILTRATION',action:'Nova slips into a secure tower while a shadowy signal pulses below the streets.',dialogue:'MIRAGE: Your agency already knows. NOVA: Then I’ll find out why they lied.',eye:[-8,-9,4],target:[0,0,1.5]},
    {title:'THE BETRAYAL',action:'The Nightfall machine powers up beneath the city as alarms flash red.',dialogue:'DR. VOSS: Silence is the only peace. NOVA: Not if it’s forced.',eye:[8,-7,3],target:[0,0,1.2]},
    {title:'THE SIGNAL',action:'Nova destroys the control link and the city lights return one district at a time.',dialogue:'NOVA: The truth is louder than any cover-up.',eye:[0,-8,8],target:[0,1,1]}
  ],
  'voltage':[
    {title:'THE STORM',action:'Lightning strikes above the city and Jay wakes with electricity dancing across his hands.',dialogue:'JAY: Maya… I think the lightning followed me home.',eye:[0,-14,5],target:[0,1,1]},
    {title:'THE THREAT',action:'Dr. Static drains the city grid, plunging whole neighborhoods into darkness.',dialogue:'MAYA: He’s pulling power from everywhere. JAY: Then I’ll give it back.',eye:[-8,-9,4],target:[0,0,1.5]},
    {title:'OVERLOAD',action:'Jay races through a power station as electric arcs whip around the turbines.',dialogue:'DR. STATIC: You cannot control this much power! JAY: I don’t have to control it alone!',eye:[8,-7,3],target:[0,0,1.2]},
    {title:'LIGHT RETURNS',action:'Jay redirects the energy safely and the city blazes back to life.',dialogue:'JAY: Power means protecting people. That’s what I choose.',eye:[0,-8,8],target:[0,1,1]}
  ],
  'shadowkeeper':[
    {title:'THE MUSEUM',action:'After closing, Eli notices the museum’s shadows moving against the light.',dialogue:'ELI: Shadows aren’t supposed to move on their own, right?',eye:[0,-14,5],target:[0,1,1]},
    {title:'THE GIFT',action:'Eli reaches toward a wall and a ribbon of darkness curls around his hand.',dialogue:'NORA: You can shape them. ELI: I would really rather not have to.',eye:[-8,-9,4],target:[0,0,1.5]},
    {title:'THE SHADOWS RISE',action:'Umbra spreads across the city as buildings lose their shadows and their light.',dialogue:'UMBRA: Every shadow belongs to me. ELI: Not the ones that choose to stand with us.',eye:[8,-7,3],target:[0,0,1.2]},
    {title:'BALANCE',action:'Eli restores the shadows and dawn returns to the city.',dialogue:'NORA: The dark is part of the light. ELI: And neither should rule alone.',eye:[0,-8,8],target:[0,1,1]}
  ]
};
