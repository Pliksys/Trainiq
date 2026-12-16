/**
 * Animaciones de los ejercicios del catálogo: GIF de ExerciseDB (versión gratuita, de AscendAPI:
 * https://oss.exercisedb.dev), permitida en proyectos personales y no comerciales citando a
 * AscendAPI (la web y la app lo citan en la ficha del ejercicio). Se enlazan desde su servidor.
 * La clave es el id del ejercicio del catálogo; el comentario, el ejercicio de ExerciseDB.
 */
export const EXERCISE_IMAGES: Record<string, string[]> = {
  "ab-wheel": ["https://static.exercisedb.dev/media/NAgVB3t.gif"], // wheel rollout
  "ankle-dorsiflexion": ["https://static.exercisedb.dev/media/uL9CsKm.gif"], // ankle circles
  "back-extension": ["https://static.exercisedb.dev/media/zhMwOwE.gif"], // hyperextension
  "back-squat": ["https://static.exercisedb.dev/media/qXTaZnJ.gif"], // barbell full squat
  "barbell-row": ["https://static.exercisedb.dev/media/eZyBC3j.gif"], // barbell bent over row
  "bench-press": ["https://static.exercisedb.dev/media/EIeI8Vf.gif"], // barbell bench press
  "biceps-curl": ["https://static.exercisedb.dev/media/NbVPDMW.gif"], // dumbbell biceps curl
  "bulgarian-split-squat": ["https://static.exercisedb.dev/media/qx4fgX7.gif"], // dumbbell single leg split squat
  "burpee": ["https://static.exercisedb.dev/media/dK9394r.gif"], // burpee
  "calf-raise": ["https://static.exercisedb.dev/media/bJYHBIN.gif"], // bodyweight standing calf raise
  "chin-up": ["https://static.exercisedb.dev/media/T2mxWqc.gif"], // chin-up
  "couch-stretch": ["https://static.exercisedb.dev/media/tFGKm99.gif"], // intermediate hip flexor and quad stretch
  "dead-bug": ["https://static.exercisedb.dev/media/iny3m5y.gif"], // dead bug
  "deadlift": ["https://static.exercisedb.dev/media/ila4NZS.gif"], // barbell deadlift
  "dips": ["https://static.exercisedb.dev/media/9WTm7dq.gif"], // chest dip
  "dumbbell-bench-press": ["https://static.exercisedb.dev/media/SpYC0Kp.gif"], // dumbbell bench press
  "dumbbell-row": ["https://static.exercisedb.dev/media/BJ0Hz5L.gif"], // dumbbell bent over row
  "dumbbell-shoulder-press": ["https://static.exercisedb.dev/media/znQUdHY.gif"], // dumbbell seated shoulder press
  "face-pull": ["https://static.exercisedb.dev/media/wqNPGCg.gif"], // cable rear delt row (with rope)
  "farmer-carry": ["https://static.exercisedb.dev/media/qPEzJjA.gif"], // farmers walk
  "front-squat": ["https://static.exercisedb.dev/media/zG0zs85.gif"], // barbell front squat
  "glute-bridge": ["https://static.exercisedb.dev/media/u0cNiij.gif"], // low glute bridge on floor
  "goblet-squat": ["https://static.exercisedb.dev/media/yn8yg1r.gif"], // dumbbell goblet squat
  "good-morning": ["https://static.exercisedb.dev/media/XlZ4lAC.gif"], // barbell good morning
  "hanging-leg-raise": ["https://static.exercisedb.dev/media/I3tsCnC.gif"], // hanging leg raise
  "hip-adduction": ["https://static.exercisedb.dev/media/oHsrypV.gif"], // Machine Seated Hip Adduction
  "hip-thrust": ["https://static.exercisedb.dev/media/qKBpF7I.gif"], // barbell glute bridge
  "incline-dumbbell-press": ["https://static.exercisedb.dev/media/ns0SIbU.gif"], // dumbbell incline bench press
  "inverted-row": ["https://static.exercisedb.dev/media/bZGHsAZ.gif"], // inverted row
  "jump-rope": ["https://static.exercisedb.dev/media/e1e76I2.gif"], // jump rope
  "jump-squat": ["https://static.exercisedb.dev/media/LIlE5Tn.gif"], // jump squat
  "kettlebell-snatch": ["https://static.exercisedb.dev/media/M74kdvm.gif"], // kettlebell double snatch
  "kettlebell-swing": ["https://static.exercisedb.dev/media/UHJlbu3.gif"], // kettlebell swing
  "lat-pulldown": ["https://static.exercisedb.dev/media/LEprlgG.gif"], // cable lat pulldown full range of motion
  "lateral-lunge": ["https://static.exercisedb.dev/media/py1HSzx.gif"], // barbell lateral lunge
  "lateral-raise": ["https://static.exercisedb.dev/media/DsgkuIt.gif"], // dumbbell lateral raise
  "leg-curl": ["https://static.exercisedb.dev/media/17lJ1kr.gif"], // Machine Lying Leg Curl
  "leg-extension": ["https://static.exercisedb.dev/media/my33uHU.gif"], // Machine Leg Extension
  "leg-press": ["https://static.exercisedb.dev/media/10Z2DXU.gif"], // sled 45° leg press
  "medicine-ball-slam": ["https://static.exercisedb.dev/media/oHg8eop.gif"], // medicine ball overhead slam
  "monster-walk": ["https://static.exercisedb.dev/media/O95afRA.gif"], // monster walk
  "mountain-climber": ["https://static.exercisedb.dev/media/RJgzwny.gif"], // mountain climber
  "nordic-curl": ["https://static.exercisedb.dev/media/ZSY3MsL.gif"], // self assisted inverse leg curl (on floor)
  "overhead-press": ["https://static.exercisedb.dev/media/Kyd9Rz5.gif"], // barbell standing wide military press
  "pallof-press": ["https://static.exercisedb.dev/media/9pa4H5m.gif"], // band horizontal pallof press
  "pistol-squat": ["https://static.exercisedb.dev/media/5bpPTHv.gif"], // kettlebell pistol squat
  "plank": ["https://static.exercisedb.dev/media/VBAWRPG.gif"], // weighted front plank
  "power-clean": ["https://static.exercisedb.dev/media/SiWCcTN.gif"], // power clean
  "pull-up": ["https://static.exercisedb.dev/media/lBDjFxJ.gif"], // pull-up
  "push-up": ["https://static.exercisedb.dev/media/I4hDWkc.gif"], // push-up
  "reverse-lunge": ["https://static.exercisedb.dev/media/SSsBDwB.gif"], // dumbbell rear lunge
  "romanian-deadlift": ["https://static.exercisedb.dev/media/wQ2c4XD.gif"], // barbell romanian deadlift
  "russian-twist": ["https://static.exercisedb.dev/media/XVDdcoj.gif"], // russian twist
  "seated-cable-row": ["https://static.exercisedb.dev/media/fUBheHs.gif"], // cable seated row
  "seated-calf-raise": ["https://static.exercisedb.dev/media/bOOdeyc.gif"], // Machine Seated Calf Raise
  "side-plank": ["https://static.exercisedb.dev/media/RKjH6Lt.gif"], // side bridge
  "single-leg-calf-raise": ["https://static.exercisedb.dev/media/1kB3Wmk.gif"], // dumbbell single leg calf raise
  "single-leg-glute-bridge": ["https://static.exercisedb.dev/media/rmEukuS.gif"], // single leg bridge with outstretched leg
  "single-leg-rdl": ["https://static.exercisedb.dev/media/gKozT8X.gif"], // dumbbell single leg deadlift
  "step-up": ["https://static.exercisedb.dev/media/aXtJhlg.gif"], // dumbbell step-up
  "trap-bar-deadlift": ["https://static.exercisedb.dev/media/jQGwmxN.gif"], // trap bar deadlift
  "triceps-pushdown": ["https://static.exercisedb.dev/media/3ZflifB.gif"], // cable pushdown
  "walking-lunge": ["https://static.exercisedb.dev/media/IZVHb27.gif"], // walking lunge
  "worlds-greatest-stretch": ["https://static.exercisedb.dev/media/DFGXwZr.gif"], // world greatest stretch
};
