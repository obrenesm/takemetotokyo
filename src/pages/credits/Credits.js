import React, { useRef, useState, Suspense } from 'react'
import { Canvas, useFrame } from '@react-three/fiber';
import { Planet } from './../../components/3d/Planet'
import { OriginalPlanet } from './../../components/3d/OriginalPlanet'
import { Airplane } from './../../components/3d/Airplane'
import { OriginalAirplane } from './../../components/3d/OriginalAirplane'
import { LanguageSwitch } from './../../components/languageswitch/LanguageSwitch'
import { useLanguage } from './../../providers/languageProvider'

import './Credits.scss';

// What I changed in a model. While it's pointed at, or after a tap or Enter, the model turns into the
// original. original: the model showing its original now ('airplane', 'planet' or null)
function Changes({ model, original, setOriginal }) {
    const { t } = useLanguage()
    const usingMouse = useRef(false)
    const active = original === model

    const hide = () => setOriginal((current) => (current === model ? null : current))

    return (
        <p>
            <button
                type='button'
                className='changes'
                aria-pressed={active}
                aria-describedby='show-original'
                onPointerEnter={(e) => {
                    usingMouse.current = e.pointerType === 'mouse'
                    if (usingMouse.current) setOriginal(model)
                }}
                onPointerLeave={(e) => {
                    if (e.pointerType === 'mouse') hide()
                    usingMouse.current = false
                }}
                // Hovering already shows it: a mouse click would only hide it again (detail is 0 for the keyboard)
                onClick={(e) => {
                    if (usingMouse.current && e.detail > 0) return
                    setOriginal(active ? null : model)
                }}
                onBlur={hide}
            >
                {t(`credits.${model}.changes`)}
            </button>
        </p>
    )
}

function CreditsTexts({ original, setOriginal }) {
    const { t } = useLanguage()

    return (
        <>
            <div className='center'>
                <h1>{t('credits.title')}</h1>
                <p>{t('credits.intro')}</p>
            </div>
            <div className='grid plain'>
                <div className='left'>
                </div>
                <div className='right'>
                    <h3>{t('credits.airplane.name')}</h3>
                    <a href='https://skfb.ly/o7IGr' target="_blank" rel="noreferrer">{t('credits.airplane.author')}</a>
                    <a className='license' href='https://creativecommons.org/licenses/by/4.0/' target="_blank" rel="noreferrer">CC BY 4.0</a>
                    <Changes model='airplane' original={original} setOriginal={setOriginal} />
                </div>
            </div>
            <div className='grid planet'>
                <div className='left'>
                    <h3>{t('credits.planet.name')}</h3>
                    <a href='https://skfb.ly/6YERJ' target="_blank" rel="noreferrer">{t('credits.planet.author')}</a>
                    <a className='license' href='https://creativecommons.org/licenses/by-nc/4.0/' target="_blank" rel="noreferrer">CC BY-NC 4.0</a>
                    <Changes model='planet' original={original} setOriginal={setOriginal} />
                </div>
            </div>
            <span id='show-original' hidden>{t('credits.showOriginal')}</span>
            {original && <span className={`original-label of-${original}`} aria-hidden='true'>{t('credits.original')}</span>}
        </>
    )
}

// Both planets turn in the same group, so the original appears at the same angle. Until the original
// has loaded, mine stays
function ThumbnailPlanet({ original }) {
    const planet = useRef(null)

    useFrame(() => { planet.current.rotation.y -= 0.01 })

    return (
        <group ref={planet} scale={0.22} position={[3,-3,0]} rotation={[0, Math.PI / 3.4, 0]}>
            {original ? <Suspense fallback={<Planet/>}><OriginalPlanet/></Suspense> : <Planet/>}
        </group>
    )
}

export function Credits() {

    document.getElementsByTagName('body')[0].classList.add('credits')

    const [original, setOriginal] = useState(null)

  return (
    <>
        <div id="main" style={{ width: '100vw', height: '100vh' }}>
            <LanguageSwitch/>
            <CreditsTexts original={original} setOriginal={setOriginal}/>
        <Canvas camera={{ fov: 75, near: 0.1, far: 100, position: [0, 0, 15] }}>
            <ambientLight intensity={0.5} />
            <spotLight position={[200, 300, -100]} angle={0.3} intensity={0.4} />
            <spotLight position={[-200, -400, 100]} angle={1} intensity={0.2} />
            <pointLight position={[-235, 235, 0]} intensity={0.2} />
            {/* The original airplane is dark blue and would get lost on the background */}
            <pointLight position={[-3, 3, 8]} distance={12} intensity={original === 'airplane' ? 1.2 : 0} />
            <Suspense fallback={null}>
                <group scale={2} position={[-3,0.5,0]} rotation={[(Math.PI / 1.5), (Math.PI / 1), -(Math.PI / 0.7)]} >
                    {original === 'airplane' ? <Suspense fallback={<Airplane/>}><OriginalAirplane/></Suspense> : <Airplane/>}
                </group>
                <ThumbnailPlanet original={original === 'planet'}/>
            </Suspense>
        </Canvas>
      </div>
    </>
  )
}
