'use client';
import { Canvas } from '@react-three/fiber'
import Model from './Model'
export default function Scene() {

    return (
        <Canvas orthographic camera={{position: [0, 0, 1], zoom: 800}}>
            <Model />
            <directionalLight intensity={3} position={[0, 0.1, 1]} />
            <ambientLight intensity={0.45} />
        </Canvas>
    )
}
