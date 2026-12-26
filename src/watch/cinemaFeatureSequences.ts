import type { CinemaShot } from './cinemaSequences';
const cameras:{eye:[number,number,number];target:[number,number,number]}[]=[
 {eye:[0,-15,5.4],target:[0,0,1.2]},
 {eye:[-10,-10,4.2],target:[-1,0,1.4]},
 {eye:[9,-8,3.4],target:[1,0,1.2]},
 {eye:[-5,-5,2.6],target:[0,0,1.1]},
 {eye:[5,-4,2.2],target:[0,0,1.3]},
 {eye:[0,-7,2.1],target:[0,0,1.5]},
 {eye:[-8,-2,3.2],target:[0,0,1.2]},
 {eye:[8,-2,3.8],target:[0,0,1.4]},
 {eye:[0,-12,8],target:[0,1,1]},
 {eye:[-4,-9,6],target:[0,0,1.7]},
 {eye:[4,-6,2.7],target:[0,0,1.4]},
 {eye:[0,-5,4.8],target:[0,0,1.1]}
];
const dialogueAdds:string[][]=[["FRANK: That pulse is rattling every window on the pier.","MAYOR BUBBLES: I approved a safety upgrade, not an ocean-sized doorbell!","MARA: Everybody back from the railing!","MARA: You can understand us?","MARA: Look at the direction they're moving.","FRANK: At high tide, if we clear the old nets.","CAPTAIN PINCH: Your boats must stay behind the red buoy.","FRANK: The tower is shaking apart!","MAYOR BUBBLES: I cannot run in these shoes!","CAPTAIN PINCH: The noise is fading.","MAYOR BUBBLES: Are we really building them a sanctuary?","FRANK: Never thought I'd share a harbor with a lobster captain."],["DINO DAN: Milo has not eaten since sunrise.","REXFORD: The audience is waiting!","DAN: He's blocking the parade because the gate is too narrow.","REXFORD: My entire opening-day show is walking away!","PENNY: There is a valley behind that ridge.","DAN: The gates are locking!","REXFORD: The fence is coming down!","DAN: Milo knows my whistle.","REXFORD: If I open that valley, the park loses its biggest attraction.","DAN: The first gate is clear!","PENNY: No cages, no stage lights. Just room to roam.","REXFORD: They're not performing. They're just being themselves."],["UMBRELLA: I have been waiting politely for eleven years.","JUNE: It is definitely a bad sign. Put it down.","EDDIE: I can offer one of those things.","REMOTE: I have assembled a committee.","JUNE: The shelves are moving again!","REMOTE: Door unlocked. Freedom selected.","JUNE: They're headed for the loading bay!","KEEPER: Every object carries a memory.","GNOME: There was a little girl who watered me every morning.","JUNE: The ledger has a name for every memory.","EDDIE: I remember this compass. I thought I'd lost it forever.","UMBRELLA: Home at last."],["COUNCILOR: The treaty delegation is already arriving.","BEEP: Competence remains unconfirmed.","LORD SPOON: Prepare the ladles!","ZED: Seat belts on!","BEEP: Asteroid on the left!","CRUMB: The noodle nebula hides our engine trail.","CRUMB: The case is drifting out of reach!","LORD SPOON: You cannot escape my fleet!","BEEP: Decoy launched. It contains 94 percent bread.","CRUMB: Docking clamps are closing!","COUNCILOR: The treaty is signed!","LORD SPOON: I have been defeated by lunch."],["VERA: Why is the skyline moving the wrong way?","CAPTAIN DRAMATIC: Citizens, your champion has arrived!","VERA: Three inches can still save the day.","TIM: Vera, are you supposed to be smoking?","BILL: Nobody can see me if nobody looks.","CAPTAIN DRAMATIC: The city is upside down!","VERA: The pulse repeats every six seconds.","BILL: I am behind the guard.","TIM: I can reach the gear, but not hold it.","PROFESSOR BACKWARDS: Your plan is already undone!","BILL: He's looking at me!","TIM: Did we actually save the city?"],["NOAH: It landed beyond the old pine trail.","LILY: It is getting dimmer.","GRANDPA: The mountain marker is older than this village.","NOAH: I packed the lantern and the scarf.","NOAH: The ice is cracking under my boot!","LILY: We can barely see the trail.","NOAH: I wish Grandpa were here.","LILY: The compass is pointing through the trees.","NOAH: The wind is pulling the scarf!","LILY: Just a little farther.","NOAH: It is bright again!","GRANDPA: You brought the light home."],["NIB: The sleigh registry says the parcel was aboard.","DASH: I can smell cinnamon and pine.","JACK: I know these streets. Get in before the snow gets worse.","NIB: The trail splits at the station!","JACK: Three wrong deliveries in one lobby.","OLIVER: My grandpa used to fix this music box.","NIB: The photograph is inside the lid.","DASH: I can see the street through the snow!","SANTA: The clock is almost at midnight.","JACK: The van is stuck.","SANTA: You do not have to be asleep to receive a gift.","JACK: I think I will call my sister."],["KITE: All emergency channels just dropped.","HALE: You have authorization to investigate, nothing more.","NOVA: The signal changes every time I approach.","MIRAGE: You are chasing the wrong target.","NOVA: The tunnel camera is looping.","HALE: The files are classified for a reason.","MIRAGE: Your own agency sent the retrieval team.","KITE: The transmitter is on the roof!","VOSS: I can end every dangerous message.","MIRAGE: The public channel is still alive.","VOSS: You have no idea what you have undone.","HALE: The city is speaking again."],["MAYA: Jay, your hair is standing straight up.","JAY: The streetlights are flickering when I walk past.","STATIC: The city will never suffer another blackout.","MAYA: The whole block just went dark.","MAYA: Hold still. I am fitting the ground wire.","JAY: The lights are back in the east wing!","STATIC: You cannot beat a network this large.","JAY: I can feel the current through the floor.","STATIC: You are too small to stop me.","MAYA: The pylons are ready.","JAY: One district at a time. Keep the load balanced.","MAYA: You saved the city and your homework is still due."],["ELI: That statue moved when I blinked.","NORA: The lantern is reacting to you.","ELI: It is following my hand.","UMBRA: You cannot guard what you cannot see.","NORA: The archive mentions a hidden chamber.","ELI: This little shadow is scared.","NORA: The city looks wrong without its shadows.","ELI: The lantern is opening the floor.","KEEPER ECHO: The first guardians mistook control for balance.","UMBRA: Join me, and no shadow will ever be lost again.","NORA: The mirrors are aligned!","UMBRA: I can hear the city again."]];
let featureShotCounter=0;
const s=(title:string,action:string,dialogue:string,i:number):CinemaShot=>{
 void i;
 const filmIndex=Math.floor(featureShotCounter/12);
 const sceneIndex=featureShotCounter%12;
 const camera=cameras[(filmIndex*7+sceneIndex*5+title.length)%cameras.length];
 const extra=dialogueAdds[filmIndex]?.[sceneIndex]??'';
 featureShotCounter++;
 return {...camera,title,action,dialogue:extra?dialogue+'\\n'+extra:dialogue};
};
export const CINEMA_FEATURES:Record<string,CinemaShot[]> = {
'claws':[
s('A QUIET MORNING','Mara surveys the reef while fishing boats return to the harbor.','MARA: The reef is changing. Something is pushing the animals out.',0),
s('THE SONAR','A new sonar tower pulses across the bay and sends a deep vibration through the water.','FRANK: We never needed that machine. MAYOR BUBBLES: It keeps the harbor safe!',1),
s('THE FIRST CLAW','A huge claw rises beside the pier, sending a wave over the boardwalk.','MAYOR BUBBLES: I would like to officially cancel today.',2),
s('CAPTAIN PINCH','The giant lobster colony gathers beyond the breakwater.','CAPTAIN PINCH: We lived here first. Turn off the noise!',3),
s('THE PANIC','The town prepares defenses while Mara studies the lobster migration.','MARA: They are fleeing the sonar. They are not attacking us.',0),
s('FRANK REMEMBERS','Frank reveals an old map of the reef and a safe passage beneath the cliffs.','FRANK: My family fished here for generations. The reef was always their home.',1),
s('THE RESCUE PLAN','Mara and Captain Pinch agree to guide the colony through the channel.','CAPTAIN PINCH: You help us reach the reef. We keep your town safe.',2),
s('HIGH TIDE','A storm surges through the harbor as the sonar tower overloads.','MARA: The tower is making the waves worse! Get everyone off the pier!',3),
s('THE BOARDWALK RUN','Mara races across the shaking pier while Frank helps the mayor evacuate.','FRANK: Move your feet, Mayor! BUBBLES: I am moving them as fast as they go!',0),
s('SILENCE','Mara reaches the control room and shuts down the sonar. The water begins to settle.','MARA: It’s quiet. Captain Pinch, take them home.',1),
s('A NEW REEF','The lobster colony returns to a protected reef as the town builds a marine sanctuary.','CAPTAIN PINCH: The sea remembers who listened.',2),
s('THE TOWN CELEBRATES','The harbor holds a festival celebrating the new sanctuary and an unlikely friendship.','MARA: We thought the sea was taking something from us. It was asking us to give something back.',3)
],
'crustaceous-park':[
s('THE GRAND OPENING','Dr. Penny Foss inspects the park before the crowds arrive.','REXFORD: Today, the greatest dinosaur park in history opens!',0),
s('THE MISSING SHOW','The dinosaurs refuse to enter the arena and gather at the enclosure gates.','DINO DAN: They will not perform. They want more room.',1),
s('THE FIRST DEMAND','A dinosaur steps into the plaza and blocks the parade route.','PENNY: They are communicating. We need to listen before someone gets hurt.',2),
s('THE WALKOUT','The herd leaves the attraction zone and marches into the park.','REXFORD: My entire opening-day show is walking away!',3),
s('THE HIDDEN VALLEY','Penny discovers an unused natural valley beyond the park boundary.','PENNY: This is what they need. A real habitat, not a stage.',0),
s('THE SECURITY LOCKDOWN','The park gates close and the herd becomes trapped between the arena and the town.','DINO DAN: They are scared. Open the gates before they stampede.',1),
s('THE BROKEN FENCE','A frightened dinosaur breaks through a barrier as visitors flee to safety.','PENNY: Nobody run toward them! Give the herd a clear path!',2),
s('THE RESCUE ROUTE','Penny and Dan guide the herd toward the valley with food and familiar calls.','DINO DAN: Easy now. The valley is just ahead.',3),
s('REXFORD’S CHOICE','Rexford must choose between saving the expensive attraction or opening the valley.','REXFORD: I built this park for people to see dinosaurs. Maybe I forgot they are living creatures.',0),
s('THE GATES OPEN','The gates swing wide and the dinosaurs move into the green valley.','PENNY: Let them choose where they want to go.',1),
s('A BETTER PARK','The park is rebuilt around conservation, observation, and open habitat.','DINO DAN: Best opening day ever. Nobody had to do a trick.',2),
s('THE HERD AT HOME','The dinosaurs settle beneath the trees as the park celebrates its new purpose.','REXFORD: The stars of the show finally have a home.',3)
],
'lord-of-the-things':[
s('THE NIGHT SHIFT','Eddie starts his first night at the world’s largest lost-property warehouse.','EDDIE: Sort the boxes, scan the labels, go home. Easy.',0),
s('THE UNMARKED BOX','A brass key opens a box with no label and a warm golden glow.','EDDIE: This is definitely not in the training manual.',1),
s('THE FIRST OBJECT','An umbrella unfolds by itself and politely asks where it belongs.','UMBRELLA: Excuse me. I believe I have been misplaced.',2),
s('THE LOST ARMY','Socks, remotes, toys, and garden gnomes wake across the warehouse.','GNOME: We demand a return to our rightful gardens!',3),
s('THE WAREHOUSE MAP','Eddie discovers shelves rearrange themselves around forgotten memories.','EDDIE: Every aisle leads somewhere different. That cannot be safe.',0),
s('THE REMOTE CONTROL','A runaway remote changes the warehouse lights and opens a door to the outside.','REMOTE: Channel one: freedom. Channel two: absolutely more freedom.',1),
s('THE GREAT ESCAPE','The objects stampede through the loading bay while Eddie tries to organize them.','EDDIE: One at a time! You cannot all be returned at once!',2),
s('THE KEEPER','The warehouse keeper explains that objects are drawn to the memories attached to them.','KEEPER: You cannot return a thing until you understand why it was lost.',3),
s('THE GNOME’S SECRET','A small garden gnome remembers the child who planted it beside a house.','GNOME: I only want to go back to the garden.',0),
s('THE RETURN ROUTE','Eddie uses the warehouse ledger to match each object to its owner.','EDDIE: We are not throwing anything away. We are helping it find home.',1),
s('THE LAST BOX','The final box contains Eddie’s own childhood keepsake, lost years ago.','EDDIE: I thought this was gone forever.',2),
s('FOUND PROPERTY','The warehouse doors open and the objects return to the people who miss them.','EDDIE: Maybe lost does not mean gone. Maybe it means waiting to be found.',3)
],
'spaceballs-lost-lunch':[
s('THE GALACTIC CRISIS','The Galactic Council announces that one sandwich remains in the known universe.','COUNCILOR: Without the sandwich, the peace treaty cannot be signed.',0),
s('THE CREW ASSEMBLES','Captain Zed recruits BEEP, Bork, and Princess Crumb for the delivery.','ZED: This is a simple mission. BEEP: That statement has never been accurate.',1),
s('LORD SPOON','Lord Spoon learns of the sandwich and launches his ridiculous fleet.','LORD SPOON: If I control lunch, I control the galaxy!',2),
s('THE FIRST JUMP','The crew launches into hyperspace with the sandwich locked in a tiny case.','BORK: I can smell it through the case. ZED: Stop smelling the cargo.',3),
s('ASTEROID BREAKFAST','The ship tumbles through an asteroid field while BEEP calculates a route.','BEEP: Evasive maneuver recommended. ZED: Do the one that looks coolest!',0),
s('THE PRINCESS’S PLAN','Princess Crumb reveals a shortcut through the abandoned noodle nebula.','CRUMB: Follow my signal. And do not touch the emergency condiments.',1),
s('THE SANDWICH LOOSE','A sudden impact sends the sandwich case drifting into open space.','BORK: THE LUNCH! ZED: Nobody panic. I am panicking quietly.',2),
s('THE SPOON FLEET','Lord Spoon corners the crew above the treaty station.','LORD SPOON: Surrender the sandwich! ZED: Have you considered ordering your own?',3),
s('THE FAKE DELIVERY','BEEP creates a decoy sandwich while Crumb sneaks the real one aboard a shuttle.','BEEP: Decoy deployed. It is 94 percent bread.',0),
s('THE FINAL APPROACH','The crew races toward the council station as the fleet closes in.','CRUMB: Zed, the docking bay is closing! ZED: Then we are going in dramatically!',1),
s('THE TREATY','The real sandwich reaches the council table and the treaty is signed.','COUNCILOR: Peace is restored. Also, who ordered extra pickles?',2),
s('LUNCH IS SERVED','The crew celebrates as Lord Spoon is assigned a very long cooking class.','ZED: We saved the galaxy. BORK: Can we eat now?',3)
],
'revengers':[
s('THE BACKWARDS MACHINE','Professor Backwards activates a machine that reverses the city’s physical rules.','PROFESSOR BACKWARDS: Forward is overrated!',0),
s('THE WRONG HEROES','Titan Tim, Volt Vera, Invisi-Bill, and Captain Dramatic answer the call.','CAPTAIN DRAMATIC: Fear not! I have arrived! TIM: You are standing behind the door.',1),
s('THREE INCHES','Tim discovers he can move objects exactly three inches left.','TIM: I can move anything. Just… not very far.',2),
s('THE LIVE WIRE','Vera tries to power the team’s communicator and accidentally shocks herself.','VERA: I control electricity! Mostly! BZZT! I meant to do that.',3),
s('INVISIBLE PROBLEMS','Bill vanishes only when nobody looks at him, making stealth nearly impossible.','BILL: Am I invisible? VERA: I am looking right at you.',0),
s('THE CITY TURNS','Buildings, traffic lights, and gravity begin reversing in unpredictable bursts.','TIM: The whole city is moving backward! CAPTAIN DRAMATIC: Then we shall move forward heroically!',1),
s('THE PLAN','The team realizes Tim’s tiny power can shift the machine’s central gear.','VERA: Three inches is exactly enough. TIM: Finally, my moment.',2),
s('THE INFILTRATION','Bill sneaks toward the control room while Vera overloads the outer locks.','BILL: Nobody look at me. Nobody. CAPTAIN DRAMATIC: I am looking respectfully.',3),
s('THE CORE','The machine spins faster as the heroes coordinate their powers.','VERA: Tim, now! TIM: Three inches to the left!',0),
s('THE LAST REVERSAL','Professor Backwards attempts one final pulse, turning the team’s attack around.','PROFESSOR BACKWARDS: You cannot defeat reverse with forward!',1),
s('THE TEAMWORK','Bill distracts the professor, Vera grounds the surge, and Tim moves the core.','BILL: Look over there! VERA: Grounding it! TIM: MOVING IT!',2),
s('THE REVENGERS','The city returns to normal and the team accepts its very unusual reputation.','CAPTAIN DRAMATIC: We are the Revengers! BILL: Please do not put that on a poster.',3)
],
'christmas-star':[
s('THE WINTER NIGHT','Lily and Noah watch a bright star fall beyond the snowy forest.','NOAH: Stars do not fall. LILY: Then we should find out what happened.',0),
s('THE LITTLE LIGHT','They discover a glowing star in the snow, dimming with every passing minute.','LILY: It is cold. We have to get it home.',1),
s('GRANDPA’S STORY','Grandpa Elias explains the star belongs on the mountain pedestal above the village.','GRANDPA: It guides the winter lights. Without it, the valley will go dark.',2),
s('THE JOURNEY BEGINS','The siblings set out with the star wrapped in Grandpa’s old scarf.','NOAH: How far is the mountain? GRANDPA: Far enough to make the story worth telling.',3),
s('THE FROZEN BRIDGE','A frozen bridge cracks beneath the snow as the children search for a safe crossing.','LILY: Hold the scarf tight. NOAH: I am holding on to everything!',0),
s('THE LOST TRAIL','A blizzard hides the path and the star grows weaker.','NOAH: We should turn back. LILY: We promised we would help it.',1),
s('THE CABIN','The children find shelter in an abandoned mountain cabin and share their last supplies.','LILY: It is still shining. NOAH: Then we still have time.',2),
s('GRANDPA’S COMPASS','A compass and a memory from Grandpa reveal the old trail through the pines.','NOAH: He knew we might need this. LILY: He always knows how to help.',3),
s('THE STEEP CLIMB','They climb the final ridge as wind sweeps the star toward the edge.','LILY: I have it! NOAH: I have you. Do not let go!',0),
s('THE LAST SPARK','The star fades almost completely, leaving only a tiny point of light.','NOAH: Please do not go out. LILY: We are almost there.',1),
s('THE PEDESTAL','The siblings place the star on the mountain pedestal and its light blooms across the sky.','LILY: We brought you home.',2),
s('CHRISTMAS LIGHTS','The valley glows as the family celebrates together beneath the restored star.','GRANDPA: The brightest light is the one we carry for each other.',3)
],
'santas-last-delivery':[
s('THE FINAL LIST','Santa checks his delivery list and discovers one present missing.','SANTA: One present left. One promise I cannot break.',0),
s('NIB’S DISCOVERY','Elf Nib finds the present label but the package has vanished from the sleigh.','NIB: It says Oliver. That is all we have to go on.',1),
s('DASH TAKES OFF','Reindeer Dash catches a scent leading toward the city.','DASH: I have the trail! JACK: You have the trail or the bakery?',2),
s('THE DELIVERY DRIVER','Jack joins the search in his old delivery van.','JACK: I have driven every street in this town. Let us find that kid.',3),
s('THE WRONG ADDRESS','The team searches an apartment building and discovers a stack of misdelivered packages.','NIB: These are all wrong! JACK: Then we fix those too.',0),
s('THE OLD PHOTOGRAPH','A shopkeeper recognizes Oliver and tells them about his late grandfather.','SHOPKEEPER: His grandpa used to bring him here every Christmas.',1),
s('THE KEEPSAKE','The missing present is found: a small music box containing a family photograph.','JACK: This is not just a toy. It is a memory.',2),
s('THE SNOWSTORM','A sudden storm blocks the main road and Dash leads the crew through the park.','DASH: Follow me! NIB: I am an elf, not a snowplow!',3),
s('THE CLOCK','Midnight approaches as the team reaches Oliver’s neighborhood.','SANTA: We are not giving up on one child.',0),
s('THE FINAL STREET','The van gets stuck and the crew carries the present the rest of the way.','JACK: We have come too far to let a snowbank win.',1),
s('THE DELIVERY','Santa quietly leaves the music box beside Oliver’s tree.','SANTA: Some gifts bring back the people we miss.',2),
s('THE MORNING','Oliver opens the music box and smiles at the photograph as dawn breaks.','OLIVER: Grandpa is still part of Christmas.',3)
],
'operation-nightfall':[
s('THE SILENCE','A coordinated blackout erases communications across the city.','NOVA: This is not a power failure. Someone switched off the world.',0),
s('THE BRIEFING','Agent Nova receives an assignment from an agency that refuses to explain the cause.','DIRECTOR: Find the source. Trust no outside channels.',1),
s('THE FIRST TRACE','Nova follows a coded signal to an abandoned communications tower.','NOVA: The signal is coming from inside our own network.',2),
s('MIRAGE','The elusive operative Mirage appears with evidence of a hidden agency program.','MIRAGE: Nightfall was never meant to protect us.',3),
s('THE UNDERGROUND ROUTE','Nova infiltrates a service tunnel beneath the city and finds a second control node.','NOVA: Two nodes. One central command. This is bigger than a blackout.',0),
s('THE AGENCY SECRET','Encrypted files reveal Dr. Voss designed Nightfall to silence public communication.','NOVA: They called it security. It is control.',1),
s('THE DOUBLE CROSS','The director orders Nova to stand down and sends a retrieval team after her.','DIRECTOR: You are compromised. NOVA: No. I am informed.',2),
s('THE SKYSCRAPER','Nova climbs the tower to reach the hidden transmitter before the final pulse.','MIRAGE: You have one chance. NOVA: One is enough.',3),
s('THE NIGHTFALL CORE','Dr. Voss activates the central machine and the city falls into total silence.','VOSS: Without noise, there is no conflict. NOVA: Without voices, there is no freedom.',0),
s('THE LAST TRANSMISSION','Nova broadcasts the hidden files through an emergency public channel.','NOVA: To everyone listening: the truth is yours now.',1),
s('THE SHUTDOWN','Nova and Mirage disable the core while the agency’s cover-up is exposed.','MIRAGE: You could have walked away. NOVA: Not while they were still in the dark.',2),
s('DAYBREAK','Communications return and Nova watches the city reconnect.','NOVA: The world was never safer in silence. It was only easier to control.',3)
],
'voltage':[
s('THE STORM','Teenager Jay is caught in a strange electrical storm and wakes with power in his hands.','JAY: Maya, I think I just charged my phone by touching it.',0),
s('THE FIRST SPARK','Jay accidentally lights up the neighborhood while trying to help a neighbor.','MAYA: You need practice. JAY: I need rubber gloves.',1),
s('DR. STATIC','Dr. Static activates The Grid and begins draining the city’s power.','STATIC: One city. One source. My control.',2),
s('THE DARK CITY','Entire blocks lose electricity as Jay watches the skyline go dark.','JAY: People need that power. I have to do something.',3),
s('MAYA’S INVENTION','Maya builds a safe grounding rig to help Jay control the current.','MAYA: You guide the energy. The rig keeps it from taking over.',0),
s('THE FIRST RESCUE','Jay restores power to a hospital wing and discovers he can redirect current.','JAY: I can give it back. MAYA: Then start with the people who need it most.',1),
s('THE GRID','The pair locate the power station where Dr. Static is storing the stolen energy.','STATIC: You cannot stop a grid that spans the whole city.',2),
s('THE POWER STATION','Jay and Maya enter the station as the turbines begin to overload.','MAYA: The core is unstable! JAY: Then we stabilize it together!',3),
s('THE OVERLOAD','Dr. Static forces the machine beyond its limits and electricity tears through the chamber.','STATIC: You are only one teenager! JAY: I am not doing this alone!',0),
s('THE CHOICE','Jay can destroy the grid or redirect its power safely back into the city.','MAYA: You have to trust yourself. JAY: I trust us.',1),
s('THE RETURN','Jay grounds the surge and sends the stolen power back through the network.','JAY: This power is for everyone.',2),
s('A BRIGHTER CITY','The lights return and Jay chooses to protect the city instead of hiding.','MAYA: So, superhero name? JAY: Let us start with homework.',3)
],
'shadowkeeper':[
s('THE NIGHT WATCH','Museum guard Eli notices a shadow moving when every light is still.','ELI: I am officially requesting a less haunted shift.',0),
s('THE LANTERN','A strange lantern reveals that the museum’s shadows are disappearing.','NORA: The shadows are being taken. The old stories were true.',1),
s('THE GIFT','Eli reaches toward a wall and shapes a shadow into a protective shield.','ELI: I can move the dark. NORA: You can listen to it.',2),
s('UMBRA RISES','Umbra appears above the city and pulls shadows from streets and buildings.','UMBRA: The dark belongs to me.',3),
s('THE ARCHIVE','Nora discovers an ancient record describing the balance between light and shadow.','NORA: Shadows are not evil. They are part of every living thing.',0),
s('THE FIRST SHADOW','Eli returns a small shadow to a frightened child and learns they can choose to help.','ELI: You are not a weapon. You are someone’s shadow.',1),
s('THE CITY FADES','Umbra steals the shadows of the museum and the streets grow strangely bright and empty.','NORA: Without shadows, the city is losing its memory.',2),
s('THE UNDERGROUND HALL','Eli follows the lantern into a hidden chamber beneath the museum.','ELI: I am done being afraid of the dark.',3),
s('THE SHADOWKEEPER','The ancient chamber reveals the first Shadowkeeper’s promise to protect the balance.','NORA: You were chosen to guard both sides, not destroy one.',0),
s('UMBRA’S OFFER','Umbra offers Eli control over every shadow if he joins the darkness.','UMBRA: You could command them all. ELI: They are not mine to command.',1),
s('THE FINAL LIGHT','Eli gathers the willing shadows and turns Umbra’s power back toward the lantern.','ELI: Light needs dark. Dark needs light. Neither rules alone.',2),
s('BALANCE RESTORED','The city’s shadows return and Eli accepts his role as the new keeper.','NORA: Every shadow has a story. ELI: And every story deserves its light.',3)
]
};
