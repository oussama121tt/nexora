# Clips VRMA pour tuteur_v2.vrm (VRM 1.0)

Générés le 2026-10-10 par Claude dans Blender 5.2.2 + add-on VRM, exportés avec `bpy.ops.export_scene.vrma`. 30 fps.
- **Mixamo** : FBX de C:\Users\User\Downloads\animations, reciblés par `retarget_vrm1.py` (52 os, corps + doigts). Pas de déplacement au sol ; seule la hauteur du bassin est conservée (s'asseoir, sauter, s'incliner) sauf pour les 25 premiers clips du tableau d'origine (bassin fixe).
- **créé (Blender)** : gestes absents du dossier, composés par poses clés dans Blender (session interactive). Pas encore de script autonome pour les régénérer : les .vrma font foi.
- **Mixamo inversé** : clip Mixamo joué à l'envers.

Conventions : la « gauche » / « droite » est celle du personnage (elle fait face à l'élève). Les clips assis supposent une chaise dans la scène (assise à ≈ 0,50 m). Locomotion jouée sur place.
Contrôles faits : hauteur max des mains et du bassin pour chaque clip ; contrôle visuel de wave, bow, sit-idle, point-right, thumbs-up-quick, scratch-head (corrigé), peace-sign, check-watch (corrigé), point-board.
Les anciens clips de ../batch/ (faits pour Untitled.vrm) NE fonctionnent PAS sur ce modèle.

## Repos et présence (idle)

| Balise | Fichier | Source |
|---|---|---|
| idle | idle.vrma | Mixamo — Standing Idle |
| idle2 | idle2.vrma | Mixamo — Breathing Idle |
| idle3 | idle3.vrma | Mixamo — Neutral Idle |
| idle-base | idle-base.vrma | Mixamo — Idle |
| happy-idle | happy-idle.vrma | Mixamo — Happy Idle |
| happy-idle2 | happy-idle2.vrma | Mixamo — Happy Idle (1) |
| bored-idle | bored-idle.vrma | Mixamo — Bored |
| calm | calm.vrma | créé (Blender) — respiration + mains apaisantes |
| look-around | look-around.vrma | Mixamo — Look Around |
| looking-around | looking-around.vrma | Mixamo — Looking Around |
| looking-down | looking-down.vrma | Mixamo — Looking Down |

## Parole et explication

| Balise | Fichier | Source |
|---|---|---|
| talk | talk.vrma | Mixamo — Talking |
| talk2 | talk2.vrma | Mixamo — Talking (1) |
| talk3 | talk3.vrma | Mixamo — Talking (3) |
| talk4 | talk4.vrma | Mixamo — Talking (4) |
| explain | explain.vrma | Mixamo — Talking (2) |
| gesturing | gesturing.vrma | Mixamo — Standing Arguing |
| gesturing2 | gesturing2.vrma | Mixamo — Standing Arguing (1) |
| presenting | presenting.vrma | Mixamo — Hands Forward Gesture |
| encouraging | encouraging.vrma | créé (Blender) — mains ouvertes paumes en l'air |
| talk-phone | talk-phone.vrma | Mixamo — Talking On Phone |

## Salutations et adieux

| Balise | Fichier | Source |
|---|---|---|
| greet | greet.vrma | Mixamo — Standing Greeting |
| wave | wave.vrma | Mixamo — Waving (cycle 0,57 s, à boucler) |
| hello | hello.vrma | Mixamo — Waving (1) |
| hello-hand | hello-hand.vrma | créé (Blender) — main levée, paume vers l'avant |
| goodbye | goodbye.vrma | Mixamo — Waving (2) |
| goodbye-side | goodbye-side.vrma | créé (Blender) — au revoir de la main sur le côté |
| two-hand-wave | two-hand-wave.vrma | créé (Blender) — salut des deux mains |
| bow | bow.vrma | Mixamo — Quick Formal Bow |
| bow-informal | bow-informal.vrma | Mixamo — Quick Informal Bow |

## Accord et désaccord

| Balise | Fichier | Source |
|---|---|---|
| nod | nod.vrma | Mixamo — Head Nod Yes |
| nodding | nodding.vrma | créé (Blender) — hochements doux |
| hard-nod | hard-nod.vrma | Mixamo — Hard Head Nod |
| lengthy-nod | lengthy-nod.vrma | Mixamo — Lengthy Head Nod |
| thoughtful-nod | thoughtful-nod.vrma | Mixamo — Thoughtful Head Nod |
| agree | agree.vrma | Mixamo — Agreeing |
| agree2 | agree2.vrma | Mixamo — Agreeing (1) |
| shake-head | shake-head.vrma | Mixamo — Shaking Head No |
| head-shake | head-shake.vrma | créé (Blender) — non de la tête (doux) |
| annoyed-shake | annoyed-shake.vrma | Mixamo — Annoyed Head Shake |
| refuse | refuse.vrma | Mixamo — No |
| rejected | rejected.vrma | Mixamo — Rejected |
| thumbs-up | thumbs-up.vrma | Mixamo — Standing Thumbs Up (s'accroupit un peu) |
| thumbs-up-quick | thumbs-up-quick.vrma | créé (Blender) — pouce levé |
| thumbs-down | thumbs-down.vrma | créé (Blender) — pouce baissé |
| ok-sign | ok-sign.vrma | créé (Blender) — signe OK |

## Réflexion et hésitation

| Balise | Fichier | Source |
|---|---|---|
| think | think.vrma | Mixamo — Thinking |
| think-shake | think-shake.vrma | Mixamo — Thoughtful Head Shake |
| hesitating | hesitating.vrma | créé (Blender) — main au menton, tête inclinée |
| scratch-head | scratch-head.vrma | créé (Blender) — se gratte la tête |
| confused | confused.vrma | créé (Blender) — tête penchée, main ouverte |
| check-watch | check-watch.vrma | créé (Blender) — regarde sa montre |

## Pointer et désigner

| Balise | Fichier | Source |
|---|---|---|
| point | point.vrma | Mixamo — Pointing |
| point-forward | point-forward.vrma | Mixamo — Pointing Forward |
| point-left | point-left.vrma | créé (Blender) — bras gauche vers la gauche du perso |
| point-right | point-right.vrma | créé (Blender) — bras droit vers la droite du perso |
| point-up | point-up.vrma | créé (Blender) — vers le haut |
| point-down | point-down.vrma | créé (Blender) — vers le bas, devant |
| point-board | point-board.vrma | créé (Blender) — se tourne et désigne le tableau derrière elle (côté droit) |
| present-board | present-board.vrma | créé (Blender) — présente le tableau, paume ouverte (côté gauche) |

## Émotions et réactions

| Balise | Fichier | Source |
|---|---|---|
| happy-gesture | happy-gesture.vrma | Mixamo — Happy Hand Gesture |
| clap | clap.vrma | Mixamo — Clapping |
| cheering | cheering.vrma | Mixamo — Cheering |
| excited | excited.vrma | Mixamo — Excited |
| excited2 | excited2.vrma | Mixamo — Excited (1) |
| victory | victory.vrma | Mixamo — Victory |
| victory2 | victory2.vrma | Mixamo — Victory (1) |
| joyful-jump | joyful-jump.vrma | Mixamo — Joyful Jump (bassin vertical) |
| laughing | laughing.vrma | Mixamo — Laughing |
| sad-idle | sad-idle.vrma | Mixamo — Sad Idle |
| sad-idle2 | sad-idle2.vrma | Mixamo — Sad Idle (1) |
| sad-walk | sad-walk.vrma | Mixamo — Sad Walk (sur place) |
| surprised | surprised.vrma | Mixamo — Surprised |
| shocked | shocked.vrma | Mixamo — Reacting |
| dismissing | dismissing.vrma | Mixamo — Dismissing Gesture |
| angry | angry.vrma | Mixamo — Angry |
| frustrated | frustrated.vrma | Mixamo — Angry Gesture |
| disappointed | disappointed.vrma | Mixamo — Disappointed |
| relieved | relieved.vrma | Mixamo — Relieved Sigh |
| bashful | bashful.vrma | Mixamo — Bashful |
| terrified | terrified.vrma | Mixamo — Terrified |
| thankful | thankful.vrma | Mixamo — Thankful |

## Encouragements et validations

| Balise | Fichier | Source |
|---|---|---|
| fist-pump | fist-pump.vrma | Mixamo — Fist Pump |
| applause | applause.vrma | Mixamo — Standing Clap (commence assis, se lève) |
| well-done | well-done.vrma | créé (Blender) — pouce levé + hochement |
| peace-sign | peace-sign.vrma | créé (Blender) — V avec deux doigts |

## Mouvements du corps

| Balise | Fichier | Source |
|---|---|---|
| shrug | shrug.vrma | Mixamo — Shrugging |
| stretch-arms | stretch-arms.vrma | Mixamo — Arm Stretching |
| stretch-neck | stretch-neck.vrma | Mixamo — Neck Stretching |
| yawn | yawn.vrma | Mixamo — Yawn |
| sit-down | sit-down.vrma | Mixamo inversé — s'asseoir (Sit To Stand inversé) |
| sit-pose | sit-pose.vrma | Mixamo — Sitting (pose fixe) |
| sit-idle | sit-idle.vrma | Mixamo — Sitting Idle |
| sit-idle2 | sit-idle2.vrma | Mixamo — Sitting Idle (1) |
| sit-talk | sit-talk.vrma | Mixamo — Sitting Talking |
| sit-clap | sit-clap.vrma | Mixamo — Sitting Clap |
| stand-up | stand-up.vrma | Mixamo — Sit To Stand |
| walk | walk.vrma | Mixamo — Walking (sur place) |
| walk-start | walk-start.vrma | Mixamo — Start Walking (sur place) |
| turn | turn.vrma | Mixamo — Turning |
| turn-left | turn-left.vrma | Mixamo — Left Turn |
| turn-right | turn-right.vrma | Mixamo — Right Turn |

Total : 102 clips. Statut : NON déposés dans client/public/animations/ (attente validation utilisateur).