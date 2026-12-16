/**
 * Fotos de los ejercicios del catálogo (inicio y final del movimiento; la web y la app las
 * alternan como un GIF). Sacadas de free-exercise-db (https://github.com/yuhonas/free-exercise-db),
 * de dominio público (Unlicense), reducidas a 480 px en WebP. Están en `apps/web/public/exercises/`.
 * La clave es el id del ejercicio del catálogo; el comentario, el ejercicio de origen.
 */
export const EXERCISE_IMAGES: Record<string, string[]> = {
  "ab-wheel": ["/exercises/ab-wheel/0.webp", "/exercises/ab-wheel/1.webp"], // Ab_Roller
  "air-squat": ["/exercises/air-squat/0.webp", "/exercises/air-squat/1.webp"], // Bodyweight_Squat
  "back-extension": ["/exercises/back-extension/0.webp", "/exercises/back-extension/1.webp"], // Hyperextensions_Back_Extensions
  "back-squat": ["/exercises/back-squat/0.webp", "/exercises/back-squat/1.webp"], // Barbell_Full_Squat
  "band-pull-apart": ["/exercises/band-pull-apart/0.webp", "/exercises/band-pull-apart/1.webp"], // Band_Pull_Apart
  "barbell-row": ["/exercises/barbell-row/0.webp", "/exercises/barbell-row/1.webp"], // Bent_Over_Barbell_Row
  "bench-press": ["/exercises/bench-press/0.webp", "/exercises/bench-press/1.webp"], // Barbell_Bench_Press_-_Medium_Grip
  "biceps-curl": ["/exercises/biceps-curl/0.webp", "/exercises/biceps-curl/1.webp"], // Dumbbell_Bicep_Curl
  "bounding": ["/exercises/bounding/0.webp", "/exercises/bounding/1.webp"], // Alternate_Leg_Diagonal_Bound
  "box-jump": ["/exercises/box-jump/0.webp", "/exercises/box-jump/1.webp"], // Front_Box_Jump
  "box-squat": ["/exercises/box-squat/0.webp", "/exercises/box-squat/1.webp"], // Box_Squat
  "bulgarian-split-squat": ["/exercises/bulgarian-split-squat/0.webp", "/exercises/bulgarian-split-squat/1.webp"], // Split_Squat_with_Dumbbells
  "burpee": [], // Burpees
  "calf-raise": ["/exercises/calf-raise/0.webp", "/exercises/calf-raise/1.webp"], // Standing_Calf_Raises
  "cat-cow": ["/exercises/cat-cow/0.webp", "/exercises/cat-cow/1.webp"], // Cat_Stretch
  "chin-up": ["/exercises/chin-up/0.webp", "/exercises/chin-up/1.webp"], // Chin-Up
  "copenhagen-plank": ["/exercises/copenhagen-plank/0.webp", "/exercises/copenhagen-plank/1.webp"], // Side_Bridge
  "couch-stretch": ["/exercises/couch-stretch/0.webp", "/exercises/couch-stretch/1.webp"], // Kneeling_Hip_Flexor
  "dead-bug": ["/exercises/dead-bug/0.webp", "/exercises/dead-bug/1.webp"], // Dead_Bug
  "deadlift": ["/exercises/deadlift/0.webp", "/exercises/deadlift/1.webp"], // Barbell_Deadlift
  "depth-jump": ["/exercises/depth-jump/0.webp", "/exercises/depth-jump/1.webp"], // Depth_Jump_Leap
  "dips": ["/exercises/dips/0.webp", "/exercises/dips/1.webp"], // Dips_-_Chest_Version
  "dumbbell-bench-press": ["/exercises/dumbbell-bench-press/0.webp", "/exercises/dumbbell-bench-press/1.webp"], // Dumbbell_Bench_Press
  "dumbbell-row": ["/exercises/dumbbell-row/0.webp", "/exercises/dumbbell-row/1.webp"], // One-Arm_Dumbbell_Row
  "dumbbell-shoulder-press": ["/exercises/dumbbell-shoulder-press/0.webp", "/exercises/dumbbell-shoulder-press/1.webp"], // Dumbbell_Shoulder_Press
  "face-pull": ["/exercises/face-pull/0.webp", "/exercises/face-pull/1.webp"], // Face_Pull
  "farmer-carry": ["/exercises/farmer-carry/0.webp", "/exercises/farmer-carry/1.webp"], // Farmers_Walk
  "foam-roll-quads": ["/exercises/foam-roll-quads/0.webp", "/exercises/foam-roll-quads/1.webp"], // Quadriceps-SMR
  "front-squat": ["/exercises/front-squat/0.webp", "/exercises/front-squat/1.webp"], // Front_Barbell_Squat
  "glute-bridge": ["/exercises/glute-bridge/0.webp", "/exercises/glute-bridge/1.webp"], // Butt_Lift_Bridge
  "goblet-squat": ["/exercises/goblet-squat/0.webp", "/exercises/goblet-squat/1.webp"], // Goblet_Squat
  "good-morning": ["/exercises/good-morning/0.webp", "/exercises/good-morning/1.webp"], // Good_Morning
  "hang-clean": ["/exercises/hang-clean/0.webp", "/exercises/hang-clean/1.webp"], // Hang_Clean
  "hanging-leg-raise": ["/exercises/hanging-leg-raise/0.webp", "/exercises/hanging-leg-raise/1.webp"], // Hanging_Leg_Raise
  "hip-adduction": ["/exercises/hip-adduction/0.webp", "/exercises/hip-adduction/1.webp"], // Thigh_Adductor
  "hip-thrust": ["/exercises/hip-thrust/0.webp", "/exercises/hip-thrust/1.webp"], // Barbell_Hip_Thrust
  "incline-dumbbell-press": ["/exercises/incline-dumbbell-press/0.webp", "/exercises/incline-dumbbell-press/1.webp"], // Incline_Dumbbell_Press
  "inverted-row": ["/exercises/inverted-row/0.webp", "/exercises/inverted-row/1.webp"], // Inverted_Row
  "jump-rope": ["/exercises/jump-rope/0.webp", "/exercises/jump-rope/1.webp"], // Rope_Jumping
  "jump-squat": ["/exercises/jump-squat/0.webp", "/exercises/jump-squat/1.webp"], // Freehand_Jump_Squat
  "kettlebell-snatch": ["/exercises/kettlebell-snatch/0.webp", "/exercises/kettlebell-snatch/1.webp"], // One-Arm_Kettlebell_Snatch
  "kettlebell-swing": ["/exercises/kettlebell-swing/0.webp", "/exercises/kettlebell-swing/1.webp"], // One-Arm_Kettlebell_Swings
  "landmine-press": ["/exercises/landmine-press/0.webp", "/exercises/landmine-press/1.webp"], // Landmine_Linear_Jammer
  "lat-pulldown": ["/exercises/lat-pulldown/0.webp", "/exercises/lat-pulldown/1.webp"], // Wide-Grip_Lat_Pulldown
  "lateral-lunge": ["/exercises/lateral-lunge/0.webp", "/exercises/lateral-lunge/1.webp"], // Barbell_Side_Split_Squat
  "lateral-raise": ["/exercises/lateral-raise/0.webp", "/exercises/lateral-raise/1.webp"], // Side_Lateral_Raise
  "leg-curl": ["/exercises/leg-curl/0.webp", "/exercises/leg-curl/1.webp"], // Lying_Leg_Curls
  "leg-extension": ["/exercises/leg-extension/0.webp", "/exercises/leg-extension/1.webp"], // Leg_Extensions
  "leg-press": ["/exercises/leg-press/0.webp", "/exercises/leg-press/1.webp"], // Leg_Press
  "medicine-ball-slam": ["/exercises/medicine-ball-slam/0.webp", "/exercises/medicine-ball-slam/1.webp"], // Overhead_Slam
  "monster-walk": ["/exercises/monster-walk/0.webp", "/exercises/monster-walk/1.webp"], // Monster_Walk
  "mountain-climber": ["/exercises/mountain-climber/0.webp", "/exercises/mountain-climber/1.webp"], // Mountain_Climbers
  "nordic-curl": ["/exercises/nordic-curl/0.webp", "/exercises/nordic-curl/1.webp"], // Natural_Glute_Ham_Raise
  "overhead-press": ["/exercises/overhead-press/0.webp", "/exercises/overhead-press/1.webp"], // Standing_Military_Press
  "pallof-press": ["/exercises/pallof-press/0.webp", "/exercises/pallof-press/1.webp"], // Pallof_Press
  "pistol-squat": ["/exercises/pistol-squat/0.webp", "/exercises/pistol-squat/1.webp"], // Kettlebell_Pistol_Squat
  "plank": ["/exercises/plank/0.webp", "/exercises/plank/1.webp"], // Plank
  "power-clean": ["/exercises/power-clean/0.webp", "/exercises/power-clean/1.webp"], // Power_Clean
  "pull-up": ["/exercises/pull-up/0.webp", "/exercises/pull-up/1.webp"], // Pullups
  "push-up": ["/exercises/push-up/0.webp", "/exercises/push-up/1.webp"], // Pushups
  "reverse-lunge": ["/exercises/reverse-lunge/0.webp", "/exercises/reverse-lunge/1.webp"], // Dumbbell_Rear_Lunge
  "romanian-deadlift": ["/exercises/romanian-deadlift/0.webp", "/exercises/romanian-deadlift/1.webp"], // Romanian_Deadlift
  "rowing-erg": ["/exercises/rowing-erg/0.webp", "/exercises/rowing-erg/1.webp"], // Rowing_Stationary
  "russian-twist": ["/exercises/russian-twist/0.webp", "/exercises/russian-twist/1.webp"], // Russian_Twist
  "seated-cable-row": ["/exercises/seated-cable-row/0.webp", "/exercises/seated-cable-row/1.webp"], // Seated_Cable_Rows
  "seated-calf-raise": ["/exercises/seated-calf-raise/0.webp", "/exercises/seated-calf-raise/1.webp"], // Seated_Calf_Raise
  "side-plank": ["/exercises/side-plank/0.webp", "/exercises/side-plank/1.webp"], // Push_Up_to_Side_Plank
  "single-leg-calf-raise": ["/exercises/single-leg-calf-raise/0.webp", "/exercises/single-leg-calf-raise/1.webp"], // Calf_Raise_On_A_Dumbbell
  "single-leg-glute-bridge": ["/exercises/single-leg-glute-bridge/0.webp", "/exercises/single-leg-glute-bridge/1.webp"], // Single_Leg_Glute_Bridge
  "single-leg-hop": ["/exercises/single-leg-hop/0.webp", "/exercises/single-leg-hop/1.webp"], // Single-Leg_Hop_Progression
  "single-leg-rdl": ["/exercises/single-leg-rdl/0.webp", "/exercises/single-leg-rdl/1.webp"], // Kettlebell_One-Legged_Deadlift
  "step-up": ["/exercises/step-up/0.webp", "/exercises/step-up/1.webp"], // Dumbbell_Step_Ups
  "superman": ["/exercises/superman/0.webp", "/exercises/superman/1.webp"], // Superman
  "thoracic-rotation": ["/exercises/thoracic-rotation/0.webp", "/exercises/thoracic-rotation/1.webp"], // Side-Lying_Floor_Stretch
  "trap-bar-deadlift": ["/exercises/trap-bar-deadlift/0.webp", "/exercises/trap-bar-deadlift/1.webp"], // Trap_Bar_Deadlift
  "triceps-pushdown": ["/exercises/triceps-pushdown/0.webp", "/exercises/triceps-pushdown/1.webp"], // Triceps_Pushdown
  "walking-lunge": ["/exercises/walking-lunge/0.webp", "/exercises/walking-lunge/1.webp"], // Barbell_Walking_Lunge
  "worlds-greatest-stretch": ["/exercises/worlds-greatest-stretch/0.webp", "/exercises/worlds-greatest-stretch/1.webp"], // Worlds_Greatest_Stretch
};
