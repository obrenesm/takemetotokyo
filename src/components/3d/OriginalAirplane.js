/*
author: mizda3d (https://sketchfab.com/mizda3d)
license: CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)
source: https://sketchfab.com/3d-models/lowpoly-airplane-c688b00388204564b96840e70aa2b5d5
title: Lowpoly Airplane
*/

import React, { useEffect, useRef } from 'react'
import { useAnimations, useGLTF } from '@react-three/drei'

const FILE = '/originals/airplane.glb'

// The airplane before my changes, with its own animation, for the credits page. The scale and
// rotation are the ones in Airplane, so it appears in the same place and at the same angle
export function OriginalAirplane() {
  const group = useRef(null)
  const { scene, animations } = useGLTF(FILE)
  const { actions, names } = useAnimations(animations, group)

  useEffect(() => {
    const action = actions[names[0]]
    action?.reset().play()
    return () => { action?.stop() }
  }, [actions, names])

  return (
    <group ref={group} scale={0.2} rotation={[Math.PI / 2, Math.PI / 1.7, 0]} dispose={null}>
      <primitive object={scene} />
    </group>
  )
}

useGLTF.preload(FILE)
