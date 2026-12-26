/*
author: BamPistache (https://sketchfab.com/karinkreeft8)
license: CC-BY-NC-4.0 (http://creativecommons.org/licenses/by-nc/4.0/)
source: https://sketchfab.com/3d-models/earth-0caafb7e837047a688a3e504c0ea74af
title: Earth
*/

import React from 'react'
import { useGLTF } from '@react-three/drei'

const FILE = '/originals/planet.glb'

// The planet before my changes, for the credits page. It has the same size and axes as Planet
export function OriginalPlanet() {
  const { scene } = useGLTF(FILE)

  return <primitive object={scene} dispose={null} />
}

useGLTF.preload(FILE)
