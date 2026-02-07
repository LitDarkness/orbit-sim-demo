import { Canvas, useFrame } from '@react-three/fiber'
import { useRef, useState, useEffect } from 'react'
import * as THREE from 'three'
import init, { UniverseWasm } from '../pkg/orbit_sim_demo'
import { OrbitControls, Stars, Line } from '@react-three/drei'

// ==========================================
// Types
// ==========================================

interface BodyConfig {
  id: number
  name: string
  mass: number
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  radius: number
  color: string
  emissive?: string
  emissiveIntensity?: number
  trailColor?: string
  predictionColor?: string
}

interface CraftConfig {
  id: number
  name: string
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  radius: number
  color: string
  emissive: string
  emissiveIntensity: number
  trailColor?: string
  predictionColor?: string
}

interface BodyData {
  name: string
  mass: string
  pos: [number, number, number]
  vel: [number, number, number]
}

interface CraftData {
  name: string
  pos: [number, number, number]
  vel: [number, number, number]
  status: string
}

// ==========================================
// Configuration
// ==========================================

// Real solar system radii (in meters)
const REAL_RADII = {
  Sun: 6.96e8,      // 696,000 km
  Earth: 6.371e6,    // 6,371 km
  Moon: 1.737e6,     // 1,737 km
}

// Scale factor: 1e-9 (10 billion times smaller)
const SCALE = 1e-9

const CELESTIAL_BODIES: BodyConfig[] = [
  {
    id: 0,
    name: 'Sun',
    mass: 1.989e30,
    x: 0, y: 0, z: 0,
    vx: 0, vy: 0, vz: 0,
    radius: REAL_RADII.Sun * SCALE,  // Real radius scaled
    color: '#ffd700',
    emissive: '#ffa500',
    emissiveIntensity: 1
  },
  {
    id: 1,
    name: 'Earth',
    mass: 5.972e24,
    x: 1.496e11, y: 0, z: 0,
    vx: 0, vy: 29780, vz: 0,
    radius: REAL_RADII.Earth * SCALE,  // Real radius scaled
    color: '#4169e1',
    trailColor: '#4169e1',
    predictionColor: '#4169ff'
  },
  {
    id: 2,
    name: 'Moon',
    mass: 7.342e22,
    x: 1.496e11 + 3.844e8, y: 0, z: 0,
    vx: 0, vy: 29780 + 1022, vz: 0,
    radius: REAL_RADII.Moon * SCALE,  // Real radius scaled
    color: '#c0c0c0',
    trailColor: '#c0c0c0',
    predictionColor: '#c0c0ff'
  }
]

const SPACECRAFTS: CraftConfig[] = [
  {
    id: 3,
    name: 'Spacecraft',
    x: 1.5e11, y: 0, z: 0,
    vx: 0, vy: 32000, vz: 0,
    radius: 1e5 * SCALE,  // 100 km scaled (virtual size)
    color: '#ff4444',
    emissive: '#ff0000',
    emissiveIntensity: 0.5,
    trailColor: '#00ff00',
    predictionColor: '#ff00ff'
  }
]

// ==========================================
// Universe Component
// ==========================================

function Universe({ 
  onFpsUpdate, 
  onInitialized,
  timeScale,
  onTimeUpdate,
  onBodyDataUpdate,
  onCraftDataUpdate,
  predictionLength,
  historyLength,
  showTrajectories,
  showPredictions,
  showLabels,
  subSteps,
  predictionStepSize,
  cameraTarget,
  referenceFrameTarget,
  onZoomUpdate
}: { 
  onFpsUpdate: (fps: number) => void
  onInitialized: () => void
  timeScale: number
  onTimeUpdate: (time: number) => void
  onBodyDataUpdate: (data: BodyData[]) => void
  onCraftDataUpdate: (data: CraftData[]) => void
  predictionLength: number
  historyLength: number
  showTrajectories: Map<number, boolean>
  showPredictions: Map<number, boolean>
  showLabels: boolean
  subSteps: number
  predictionStepSize: number
  cameraTarget: number | null
  referenceFrameTarget: number | null
  onZoomUpdate: (distance: number) => void
}) {
  const universeRef = useRef<UniverseWasm | null>(null)
  const [initialized, setInitialized] = useState(false)
  const frameCount = useRef(0)
  const lastTime = useRef(performance.now())
  const lastUpdateTime = useRef(performance.now())
  const lastPredictionUpdate = useRef(performance.now())
  const accumulatedTime = useRef(0)
  
  // Reference frame position (for future camera following and coordinate transformation)
  const referenceFramePositionRef = useRef<THREE.Vector3>(new THREE.Vector3(0, 0, 0))
  
  // Dynamic refs for bodies
  const bodyRefs = useRef<Map<number, THREE.Mesh>>(new Map())
  const bodyTrailRefs = useRef<Map<number, THREE.Line>>(new Map())
  const bodyTrailPositions = useRef<Map<number, THREE.Vector3[]>>(new Map())
  const bodyLabelRefs = useRef<Map<number, THREE.Sprite>>(new Map())
  const bodyMarkerRefs = useRef<Map<number, THREE.Sprite>>(new Map())
  
  // Dynamic refs for spacecraft
  const craftRefs = useRef<Map<number, THREE.Mesh>>(new Map())
  const craftTrailRefs = useRef<Map<number, THREE.Line>>(new Map())
  const craftTrailPositions = useRef<Map<number, THREE.Vector3[]>>(new Map())
  const craftLabelRefs = useRef<Map<number, THREE.Sprite>>(new Map())
  const craftMarkerRefs = useRef<Map<number, THREE.Sprite>>(new Map())
  
  // OrbitControls ref
  const controlsRef = useRef<any>(null)
  
  // Prediction points for each spacecraft (R3F will handle rendering)
  const [craftPredictionPoints, setCraftPredictionPoints] = useState<Map<number, THREE.Vector3[]>>(new Map())
  const [bodyPredictionPoints, setBodyPredictionPoints] = useState<Map<number, THREE.Vector3[]>>(new Map())

  // Initialize trail and prediction position maps
  useEffect(() => {
    CELESTIAL_BODIES.forEach(body => {
      bodyTrailPositions.current.set(body.id, [])
      setBodyPredictionPoints(prev => {
        const updated = new Map(prev)
        updated.set(body.id, [])
        return updated
      })
    })
    SPACECRAFTS.forEach(craft => {
      craftTrailPositions.current.set(craft.id, [])
      setCraftPredictionPoints(prev => {
        const updated = new Map(prev)
        updated.set(craft.id, [])
        return updated
      })
    })
  }, [])

  // Initialize WASM universe
  useEffect(() => {
    const initUniverse = async () => {
      try {
        await init()
        const universe = new UniverseWasm(6.674e-11)
        
        // Add celestial bodies (WASM uses array index, not config ID)
        CELESTIAL_BODIES.forEach((body, idx) => {
          universe.add_celestial_body(
            idx as number,  // Use array index for WASM
            body.mass,
            body.x, body.y, body.z,
            body.vx, body.vy, body.vz,
            body.radius // Convert visual radius to physical radius
          )
        })
        
        // Add spacecraft (WASM uses array index, not config ID)
        // console.log('=== INITIALIZING SPACECRAFTS ===')
        SPACECRAFTS.forEach((craft, idx) => {
          // console.log(`Adding spacecraft idx=${idx}, name=${craft.name}:`)
          // console.log(`  Position: (${craft.x}, ${craft.y}, ${craft.z})`)
          // console.log(`  Velocity: (${craft.vx}, ${craft.vy}, ${craft.vz})`)
          universe.add_spacecraft(
            idx as number,  // Use array index for WASM
            craft.x, craft.y, craft.z,
            craft.vx, craft.vy, craft.vz
          )
          // console.log(`  Spacecraft added successfully`)
        })
        // console.log('=== SPACECRAFTS INITIALIZED ===')
        
        universeRef.current = universe
        setInitialized(true)
        onInitialized()
      } catch (error) {
        console.error('Failed to initialize universe:', error)
      }
    }
    
    initUniverse()
  }, [])

  // Update prediction line for a specific object
  const updatePredictionForObject = (configId: number, isCraft: boolean) => {
    const universe = universeRef.current
    if (!universe) return

    const steps = Math.floor(predictionLength)
    const stepDt = predictionStepSize  // User-controlled prediction step size (seconds)

    let trajectory: number[] = []
    if (isCraft) {
      // Convert config ID to WASM index for spacecraft
      const craftIdx = SPACECRAFTS.findIndex(c => c.id === configId)
      if (craftIdx >= 0) {
        const wasmTrajectory = universe.predict_trajectory(craftIdx, steps, stepDt)
        trajectory = Array.from(wasmTrajectory)
      }
    } else {
      // For celestial bodies, we need to create a temporary universe for prediction
      // This is a limitation of current WASM API
      trajectory = []
    }
    
    // Convert trajectory to Vector3 array
    const points: THREE.Vector3[] = []
    
    for (let i = 0; i < trajectory.length; i += 3) {
      if (i + 2 < trajectory.length) {
        points.push(new THREE.Vector3(
          trajectory[i] * SCALE,
          trajectory[i + 1] * SCALE,
          trajectory[i + 2] * SCALE
        ))
      }
    }
    
    // Update React state (R3F will handle rendering)
    if (isCraft) {
      setCraftPredictionPoints(prev => {
        const updated = new Map(prev)
        updated.set(configId, points)
        return updated
      })
    } else {
      setBodyPredictionPoints(prev => {
        const updated = new Map(prev)
        updated.set(configId, points)
        return updated
      })
    }
  }

  // Update all predictions
  const updateAllPredictions = () => {
    SPACECRAFTS.forEach(craft => {
      if (showPredictions.get(craft.id)) {
        updatePredictionForObject(craft.id, true)
      }
    })
    // Note: Celestial body prediction not implemented due to WASM API limitation
  }

  // Update prediction when settings change (only on predictionLength and timeScale, not showPredictions)
  useEffect(() => {
    if (initialized) {
      updateAllPredictions()
    }
  }, [predictionLength, timeScale, initialized])

  // Clear trail data when trajectory visibility changes
  useEffect(() => {
    CELESTIAL_BODIES.forEach(body => {
      const isVisible = showTrajectories.get(body.id)
      const positions = bodyTrailPositions.current.get(body.id)
      if (positions && !isVisible) {
        positions.length = 0
        const trailLine = bodyTrailRefs.current.get(body.id)
        if (trailLine) {
          const emptyGeometry = new THREE.BufferGeometry()
          trailLine.geometry.dispose()
          trailLine.geometry = emptyGeometry
        }
      }
    })
    SPACECRAFTS.forEach(craft => {
      const isVisible = showTrajectories.get(craft.id)
      const positions = craftTrailPositions.current.get(craft.id)
      if (positions && !isVisible) {
        positions.length = 0
        const trailLine = craftTrailRefs.current.get(craft.id)
        if (trailLine) {
          const emptyGeometry = new THREE.BufferGeometry()
          trailLine.geometry.dispose()
          trailLine.geometry = emptyGeometry
        }
      }
    })
  }, [showTrajectories])

  // Physics and render loop
  useFrame((state, delta) => {
    const universe = universeRef.current
    if (!universe) return

    // Get absolute position from WASM (not transformed by reference frame)
    const getAbsolutePosition = (id: number): THREE.Vector3 | null => {
      const body = CELESTIAL_BODIES.find(b => b.id === id)
      const craft = SPACECRAFTS.find(c => c.id === id)
      
      if (body) {
        const bodyIdx = CELESTIAL_BODIES.findIndex(b => b.id === id)
        const pos = universe.get_body_pos(bodyIdx)
        if (pos) {
          return new THREE.Vector3(pos[0] * SCALE, pos[1] * SCALE, pos[2] * SCALE)
        }
      }
      
      if (craft) {
        const craftIdx = SPACECRAFTS.findIndex(c => c.id === id)
        const pos = universe.get_craft_pos(craftIdx)
        if (pos) {
          return new THREE.Vector3(pos[0] * SCALE, pos[1] * SCALE, pos[2] * SCALE)
        }
      }
      
      return null
    }

    // Update reference frame position based on target (use absolute position)
    if (referenceFrameTarget !== null) {
      const refPos = getAbsolutePosition(referenceFrameTarget)
      if (refPos) {
        referenceFramePositionRef.current.copy(refPos)
      }
    } else {
      referenceFramePositionRef.current.set(0, 0, 0)
    }

    // Camera Follow: Use OrbitControls with all features enabled
    if (cameraTarget !== null && controlsRef.current) {
      // Enable all OrbitControls features (let user control zoom and rotate)
      controlsRef.current.enableZoom = true
      controlsRef.current.enableRotate = true
      controlsRef.current.enablePan = true
      
      // Set target to the object we want to follow
      const targetPos = getAbsolutePosition(cameraTarget)
      if (targetPos) {
        controlsRef.current.target.copy(targetPos)
      }
    } else {
      // Free camera mode - enable all OrbitControls features
      if (controlsRef.current) {
        controlsRef.current.enableZoom = true
        controlsRef.current.enableRotate = true
        controlsRef.current.enablePan = true
        controlsRef.current.target.set(0, 0, 0)
      }
      
      // Update zoom distance from OrbitControls
      if (controlsRef.current) {
        const distance = state.camera.position.distanceTo(controlsRef.current.target)
        onZoomUpdate(distance)
      }
    }

    // FPS calculation
    frameCount.current++
    const currentTime = performance.now()
    if (currentTime - lastTime.current >= 1000) {
      const fps = frameCount.current
      onFpsUpdate(fps)
      frameCount.current = 0
      lastTime.current = currentTime
    }

    // Physics stepping with user-controlled subSteps
    const dt = (delta * 86400 * timeScale) / subSteps
    
    for (let i = 0; i < subSteps; i++) {
      universe.step(dt)
    }

    // Manual time accumulation
    accumulatedTime.current += delta * 86400 * timeScale

    // Update all celestial bodies (use array index for WASM, body.id for refs/state)
    CELESTIAL_BODIES.forEach((body, idx) => {
      const pos = universe.get_body_pos(idx)
      const vel = universe.get_body_vel(idx)
      
      // Debug: Print data for each body
      // if (frameCount.current % 60 === 0) {
      //   console.log(`Body idx=${idx}, name=${body.name}: pos=${pos ? `[${pos[0]},${pos[1]},${pos[2]}]` : 'null'}, vel=${vel ? `[${vel[0]},${vel[1]},${vel[2]}]` : 'null'}`)
      // }
      
      if (pos && vel) {
        const posArr: [number, number, number] = [pos[0], pos[1], pos[2]]
        const velArr: [number, number, number] = [vel[0], vel[1], vel[2]]
        
        // Update 3D mesh position (use body.id for ref lookup)
        const mesh = bodyRefs.current.get(body.id)
        if (mesh) {
          // Transform to reference frame coordinates
          mesh.position.set(
            (posArr[0] * SCALE) - referenceFramePositionRef.current.x,
            (posArr[1] * SCALE) - referenceFramePositionRef.current.y,
            (posArr[2] * SCALE) - referenceFramePositionRef.current.z
          )
          
          // Update label and marker positions and scale
          const label = bodyLabelRefs.current.get(body.id)
          const marker = bodyMarkerRefs.current.get(body.id)
          if (label) {
            label.position.set(
              mesh.position.x,
              mesh.position.y + body.radius * 5,
              mesh.position.z
            )
            // Fixed visual size: adjust scale based on camera distance
            const distance = state.camera.position.distanceTo(mesh.position)
            const baseScale = 10
            const scaleFactor = distance / 100
            const scale = baseScale * scaleFactor
            label.scale.set(scale, scale * 0.25, 1)
          }
          if (marker) {
            marker.position.copy(mesh.position)
            // Fixed visual size
            const distance = state.camera.position.distanceTo(mesh.position)
            const baseScale = 1
            const scaleFactor = distance / 100
            const scale = baseScale * scaleFactor
            marker.scale.set(scale, scale, 1)
          }
        }

        // Update trail line (use body.id for state tracking)
        if (showTrajectories.get(body.id)) {
          const positions = bodyTrailPositions.current.get(body.id)
          if (positions) {
            positions.push(new THREE.Vector3(
              posArr[0] * SCALE,
              posArr[1] * SCALE,
              posArr[2] * SCALE
            ))
            
            if (positions.length > historyLength) {
              positions.shift()
            }

            const trailLine = bodyTrailRefs.current.get(body.id)
            if (trailLine) {
              const geometry = new THREE.BufferGeometry().setFromPoints(positions)
              trailLine.geometry.dispose()
              trailLine.geometry = geometry
            }
          }
        }

        // Throttle UI updates
        if (currentTime - lastUpdateTime.current >= 100) {
          onBodyDataUpdate([{
            name: body.name,
            mass: body.mass.toExponential(3),
            pos: posArr,
            vel: velArr
          }])
        }
      }
    })

    // Update all spacecraft (use array index for WASM, craft.id for refs/state)
    SPACECRAFTS.forEach((craft, idx) => {
      const pos = universe.get_craft_pos(idx)
      const vel = universe.get_craft_vel(idx)
      const status = universe.get_craft_status(idx)
      
      // Debug: Print data for spacecraft
      // if (frameCount.current % 60 === 0) {
      //   console.log(`Craft idx=${idx}, id=${craft.id}, name=${craft.name}:`)
      //   console.log(`  pos=${pos ? `[${pos[0]},${pos[1]},${pos[2]}]` : 'null'}`)
      //   console.log(`  vel=${vel ? `[${vel[0]},${vel[1]},${vel[2]}]` : 'null'}`)
      //   console.log(`  status=${status}`)
      // }
      
      if (pos && vel) {
        const posArr: [number, number, number] = [pos[0], pos[1], pos[2]]
        const velArr: [number, number, number] = [vel[0], vel[1], vel[2]]
        
        // Update 3D mesh position (use craft.id for ref lookup)
        const mesh = craftRefs.current.get(craft.id)
        if (mesh) {
          // Transform to reference frame coordinates
          mesh.position.set(
            (posArr[0] * SCALE) - referenceFramePositionRef.current.x,
            (posArr[1] * SCALE) - referenceFramePositionRef.current.y,
            (posArr[2] * SCALE) - referenceFramePositionRef.current.z
          )
          
          // Update label and marker positions and scale
          const label = craftLabelRefs.current.get(craft.id)
          const marker = craftMarkerRefs.current.get(craft.id)
          if (label) {
            label.position.set(
              mesh.position.x,
              mesh.position.y + craft.radius * 5,
              mesh.position.z
            )
            // Fixed visual size: adjust scale based on camera distance
            const distance = state.camera.position.distanceTo(mesh.position)
            const baseScale = 10
            const scaleFactor = distance / 100
            const scale = baseScale * scaleFactor
            label.scale.set(scale, scale * 0.25, 1)
          }
          if (marker) {
            marker.position.copy(mesh.position)
            // Fixed visual size
            const distance = state.camera.position.distanceTo(mesh.position)
            const baseScale = 1
            const scaleFactor = distance / 100
            const scale = baseScale * scaleFactor
            marker.scale.set(scale, scale, 1)
          }
        }

        // Update trail line (use craft.id for state tracking)
        if (showTrajectories.get(craft.id)) {
          const positions = craftTrailPositions.current.get(craft.id)
          if (positions) {
            positions.push(new THREE.Vector3(
              posArr[0] * SCALE,
              posArr[1] * SCALE,
              posArr[2] * SCALE
            ))
            
            if (positions.length > historyLength) {
              positions.shift()
            }

            const trailLine = craftTrailRefs.current.get(craft.id)
            if (trailLine) {
              const geometry = new THREE.BufferGeometry().setFromPoints(positions)
              trailLine.geometry.dispose()
              trailLine.geometry = geometry
            }
          }
        }

        // Throttle UI updates
        if (currentTime - lastUpdateTime.current >= 100) {
          onCraftDataUpdate([{
            name: craft.name,
            pos: posArr,
            vel: velArr,
            status: status === 0 ? 'Active' : 'Crashed'
          }])
        }
      }
    })

    // Update time
    if (currentTime - lastUpdateTime.current >= 100) {
      onTimeUpdate(accumulatedTime.current)
      lastUpdateTime.current = currentTime
    }

    // Update predictions periodically
    if (currentTime - lastPredictionUpdate.current >= 500) {
      updateAllPredictions()
      lastPredictionUpdate.current = currentTime
    }
  })

  if (!initialized) {
    return null
  }

  return (
    <>
      <ambientLight intensity={0.5} />
      <pointLight position={[0, 0, 0]} intensity={2} />
      <Stars radius={300} depth={50} count={5000} factor={4} saturation={0} fade speed={1} />
      
      {/* Render Celestial Bodies */}
      {CELESTIAL_BODIES.map(body => {
        const predictionPoints = bodyPredictionPoints.get(body.id) || []
        return (
          <group 
            key={body.id}
          >
            <mesh 
              ref={el => { if (el) bodyRefs.current.set(body.id, el) }}
            >
              <sphereGeometry args={[body.radius, 32, 32]} />
              <meshStandardMaterial 
                color={body.color} 
                emissive={body.emissive} 
                emissiveIntensity={body.emissiveIntensity || 0} 
              />
            </mesh>
            
            {/* Marker Sprite (at body center) */}
            <sprite 
              ref={el => { if (el) bodyMarkerRefs.current.set(body.id, el) }}
            >
              <spriteMaterial 
                map={createMarkerTexture(body.color)} 
                transparent={true}
                depthTest={false}
              />
            </sprite>
            
            {/* Label Sprite (at body top) */}
            {showLabels && (
              <sprite 
                ref={el => { if (el) bodyLabelRefs.current.set(body.id, el) }}
              >
                <spriteMaterial 
                  map={createLabelTexture(body.name)} 
                  transparent={true}
                  depthTest={false}
                />
              </sprite>
            )}
            
            {/* Trail Line */}
            {(() => {
              const positions = bodyTrailPositions.current.get(body.id) || []
              if (!showTrajectories.get(body.id) || positions.length < 2) return null
              
              const relativePoints = positions.map(p => 
                new THREE.Vector3(
                  p.x - referenceFramePositionRef.current.x,
                  p.y - referenceFramePositionRef.current.y,
                  p.z - referenceFramePositionRef.current.z
                )
              )
              
              return (
                <Line
                  points={relativePoints}
                  color={body.trailColor || body.color}
                  lineWidth={2}
                  opacity={0.8}
                  transparent={true}
                />
              )
            })()}
            
            {/* Prediction Line */}
            {predictionPoints.length > 0 && !!showPredictions.get(body.id) && (() => {
              const relativePoints = predictionPoints.map(p => 
                new THREE.Vector3(
                  p.x - referenceFramePositionRef.current.x,
                  p.y - referenceFramePositionRef.current.y,
                  p.z - referenceFramePositionRef.current.z
                )
              )
              
              return (
                <Line
                  points={relativePoints}
                  color={body.predictionColor || '#ff00ff'}
                  lineWidth={1.5}
                  opacity={0.6}
                  transparent={true}
                />
              )
            })()}
          </group>
        )
      })}
      
      {/* Render Spacecraft */}
      {SPACECRAFTS.map(craft => {
        const predictionPoints = craftPredictionPoints.get(craft.id) || []
        return (
          <group 
            key={craft.id}
          >
            <mesh 
              ref={el => { if (el) craftRefs.current.set(craft.id, el) }}
            >
              <sphereGeometry args={[craft.radius, 16, 16]} />
              <meshStandardMaterial 
                color={craft.color} 
                emissive={craft.emissive} 
                emissiveIntensity={craft.emissiveIntensity} 
              />
            </mesh>
            
            {/* Marker Sprite (at craft center) */}
            <sprite 
              ref={el => { if (el) craftMarkerRefs.current.set(craft.id, el) }}
            >
              <spriteMaterial 
                map={createMarkerTexture(craft.color)} 
                transparent={true}
                depthTest={false}
              />
            </sprite>
            
            {/* Label Sprite (at craft top) */}
            {showLabels && (
              <sprite 
                ref={el => { if (el) craftLabelRefs.current.set(craft.id, el) }}
              >
                <spriteMaterial 
                  map={createLabelTexture(craft.name)} 
                  transparent={true}
                  depthTest={false}
                />
              </sprite>
            )}
            
            {/* Trail Line */}
            {(() => {
              const positions = craftTrailPositions.current.get(craft.id) || []
              if (!showTrajectories.get(craft.id) || positions.length < 2) return null
              
              const relativePoints = positions.map(p => 
                new THREE.Vector3(
                  p.x - referenceFramePositionRef.current.x,
                  p.y - referenceFramePositionRef.current.y,
                  p.z - referenceFramePositionRef.current.z
                )
              )
              
              return (
                <Line
                  points={relativePoints}
                  color={craft.trailColor || '#00ff00'}
                  lineWidth={2}
                  opacity={0.8}
                  transparent={true}
                />
              )
            })()}
            
            {/* Prediction Line */}
            {predictionPoints.length > 0 && !!showPredictions.get(craft.id) && (() => {
              const relativePoints = predictionPoints.map(p => 
                new THREE.Vector3(
                  p.x - referenceFramePositionRef.current.x,
                  p.y - referenceFramePositionRef.current.y,
                  p.z - referenceFramePositionRef.current.z
                )
              )
              
              return (
                <Line
                  points={relativePoints}
                  color={craft.predictionColor || '#ff00ff'}
                  lineWidth={1.5}
                  opacity={0.6}
                  transparent={true}
                />
              )
            })()}
          </group>
        )
      })}
      
      <OrbitControls 
        ref={controlsRef}
        enablePan={true} 
        enableZoom={true} 
        enableRotate={true}
        enableDamping={false}
        minDistance={0.01}
        maxDistance={2000}
      />
    </>
  )
}

// ==========================================
// Sprite Components
// ==========================================

// Create a canvas texture for text labels (transparent background)
function createLabelTexture(text: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 64
  const ctx = canvas.getContext('2d')!
  
  // Transparent background (no fill)
  // Text
  ctx.fillStyle = 'white'
  ctx.font = 'bold 32px monospace'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, 128, 32)
  
  return new THREE.CanvasTexture(canvas)
}

// Create a canvas texture for color markers
function createMarkerTexture(color: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 128
  const ctx = canvas.getContext('2d')!
  
  // Solid circle (no gradient)
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(64, 64, 64, 0, Math.PI * 2)
  ctx.fill()
  
  return new THREE.CanvasTexture(canvas)
}

// ==========================================
// Collapsible Panel Component
// ==========================================

function CollapsiblePanel({ 
  title, 
  isOpen, 
  onToggle, 
  children,
  defaultOpen = false
}: { 
  title: string
  isOpen: boolean
  onToggle: () => void
  children: React.ReactNode
  defaultOpen?: boolean
}) {
  const [localOpen, setLocalOpen] = useState(defaultOpen)

  return (
    <div style={{ marginBottom: '12px' }}>
      <div 
        onClick={() => {
          onToggle()
          setLocalOpen(!localOpen)
        }}
        style={{
          padding: '10px 12px',
          background: 'rgba(255,255,255, 0.05)',
          color: 'white',
          cursor: 'pointer',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          userSelect: 'none',
          borderRadius: '4px',
          border: '1px solid rgba(255, 255, 255, 0.1)',
          transition: 'background 0.2s'
        }}
        onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(255, 255, 255, 0.1)'}
        onMouseLeave={(e) => e.currentTarget.style.background = 'rgba(255, 255, 255, 0.05)'}
      >
        <span style={{ fontWeight: 'bold' }}>{title}</span>
        <span>{localOpen ? '▼' : '▶'}</span>
      </div>
      
      {localOpen && (
        <div style={{
          padding: '12px',
          background: 'rgba(0, 0, 0, 0.3)',
          borderRadius: '0 0 4px 4px',
          border: '1px solid rgba(255, 255, 255, 0.1)',
          borderTop: 'none'
        }}>
          {children}
        </div>
      )}
    </div>
  )
}

// ==========================================
// Object Control Panel Component
// ==========================================

function ObjectControlPanel({
  object,
  data,
  showTrajectory,
  showPrediction,
  onToggleTrajectory,
  onTogglePrediction
}: {
  object: BodyConfig | CraftConfig
  data: BodyData | CraftData | null
  showTrajectory: boolean
  showPrediction: boolean
  onToggleTrajectory: () => void
  onTogglePrediction: () => void
}) {
  const formatNumber = (num: number, decimals = 2) => {
    if (Math.abs(num) >= 1e11) return (num / 1e11).toFixed(decimals) + 'e11'
    if (Math.abs(num) >= 1e8) return (num / 1e8).toFixed(decimals) + 'e8'
    if (Math.abs(num) >= 1e5) return (num / 1e5).toFixed(decimals) + 'e5'
    if (Math.abs(num) >= 1e3) return (num / 1e3).toFixed(decimals) + 'e3'
    return num.toFixed(decimals)
  }

  const isCraft = 'status' in object

  return (
    <div style={{ fontSize: '10px', color: '#aaa' }}>
      {/* Position */}
      {data && (
        <div style={{ marginBottom: '8px' }}>
          <div style={{ color: '#888', marginBottom: '3px' }}>Position (m):</div>
          <div>({formatNumber(data.pos[0])}, {formatNumber(data.pos[1])}, {formatNumber(data.pos[2])})</div>
        </div>
      )}
      
      {/* Velocity */}
      {data && (
        <div style={{ marginBottom: '8px' }}>
          <div style={{ color: '#888', marginBottom: '3px' }}>Velocity (m/s):</div>
          <div>({formatNumber(data.vel[0])}, {formatNumber(data.vel[1])}, {formatNumber(data.vel[2])})</div>
        </div>
      )}
      
      {/* Status (for spacecraft) */}
      {isCraft && data && 'status' in data && (
        <div style={{ marginBottom: '8px' }}>
          <div style={{ color: '#888', marginBottom: '3px' }}>Status:</div>
          <div style={{ 
            color: data.status === 'Active' ? '#44ff' : '#ff4444',
            fontWeight: 'bold'
          }}>
            {data.status}
          </div>
        </div>
      )}
      
      {/* Mass (for bodies) */}
      {!isCraft && 'mass' in object && (
        <div style={{ marginBottom: '8px' }}>
          <div style={{ color: '#888', marginBottom: '3px' }}>Mass (kg):</div>
          <div>{object.mass.toExponential(3)}</div>
        </div>
      )}
      
      {/* Controls */}
      <div style={{ 
        marginTop: '12px', 
        paddingTop: '12px', 
        borderTop: '1px solid rgba(255, 255, 255, 0.1)' 
      }}>
        {/* Trail Toggle */}
        <label style={{ 
          display: 'flex', 
          alignItems: 'center', 
          marginBottom: '8px',
          cursor: 'pointer',
          userSelect: 'none'
        }}>
          <input
            type="checkbox"
            checked={showTrajectory}
            onChange={onToggleTrajectory}
            style={{ marginRight: '8px', cursor: 'pointer' }}
          />
          <span>Show Trail</span>
          <div style={{ 
            marginLeft: '8px', 
            width: '20px', 
            height: '3px', 
            background: object.trailColor || object.color 
          }}></div>
        </label>
        
        {/* Prediction Toggle */}
        <label style={{ 
          display: 'flex', 
          alignItems: 'center',
          cursor: 'pointer',
          userSelect: 'none'
        }}>
          <input
            type="checkbox"
            checked={showPrediction}
            onChange={onTogglePrediction}
            style={{ marginRight: '8px', cursor: 'pointer' }}
          />
          <span>Show Prediction</span>
          <div style={{ 
            marginLeft: '8px', 
            width: '20px', 
            height: '3px', 
            background: object.predictionColor || '#ff00ff',
            opacity: 0.5
          }}></div>
        </label>
      </div>
    </div>
  )
}

// ==========================================
// Console Component
// ==========================================

function ConsolePanel({ 
  isOpen, 
  onToggle,
  timeScale,
  onTimeScaleChange,
  simTime,
  bodyData,
  craftData,
  predictionLength,
  onPredictionLengthChange,
  historyLength,
  onHistoryLengthChange,
  subSteps,
  onSubStepsChange,
  predictionStepSize,
  onPredictionStepSizeChange,
  showTrajectories,
  onToggleTrajectory,
  showPredictions,
  onTogglePrediction,
  showLabels,
  onToggleLabels,
  cameraTarget,
  onCameraTargetChange,
  referenceFrameTarget,
  onReferenceFrameChange
}: {
  isOpen: boolean
  onToggle: () => void
  timeScale: number
  onTimeScaleChange: (scale: number) => void
  simTime: number
  bodyData: Map<string, BodyData>
  craftData: Map<string, CraftData>
  predictionLength: number
  onPredictionLengthChange: (length: number) => void
  historyLength: number
  onHistoryLengthChange: (length: number) => void
  subSteps: number
  onSubStepsChange: (steps: number) => void
  predictionStepSize: number
  onPredictionStepSizeChange: (size: number) => void
  showTrajectories: Map<number, boolean>
  onToggleTrajectory: (id: number) => void
  showPredictions: Map<number, boolean>
  onTogglePrediction: (id: number) => void
  showLabels: boolean
  onToggleLabels: () => void
  cameraTarget: number | null
  onCameraTargetChange: (target: number | null) => void
  referenceFrameTarget: number | null
  onReferenceFrameChange: (target: number | null) => void
}) {
  const formatTime = (seconds: number) => {
    const days = Math.floor(seconds / 86400)
    const hours = Math.floor((seconds % 86400) / 3600)
    const minutes = Math.floor((seconds % 3600) / 60)
    const secs = Math.floor(seconds % 60)
    return `${days}d ${hours}h ${minutes}m ${secs}s`
  }

  return (
    <div style={{
      position: 'absolute',
      top: '10px',
      right: '10px',
      width: '400px',
      maxHeight: 'calc(100vh - 20px)',
      background: 'rgba(0, 0, 0, 0.95)',
      borderRadius: '8px',
      overflow: 'hidden',
      zIndex: 20,
      fontFamily: 'monospace',
      fontSize: '12px',
      border: '1px solid rgba(255, 255, 255, 0.3)',
      boxShadow: '0 4px 20px rgba(0, 0, 0, 0.5)'
    }}>
      {/* Header */}
      <div 
        onClick={onToggle}
        style={{
          padding: '12px 15px',
          background: 'rgba(0, 255, 0, 0.1)',
          color: 'white',
          cursor: 'pointer',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          userSelect: 'none',
          borderBottom: '1px solid rgba(255, 255, 255, 0.2)'
        }}
      >
        <span style={{ fontWeight: 'bold' }}>🚀 Mission Control</span>
        <span>{isOpen ? '▼' : '▶'}</span>
      </div>

      {/* Content */}
      {isOpen && (
        <div style={{
          padding: '15px',
          color: 'white',
          overflowY: 'auto',
          maxHeight: 'calc(100vh - 100px)'
        }}>
          {/* Time Scale Control */}
          <CollapsiblePanel 
            title="⏱️ Time Scale" 
            isOpen={true} 
            onToggle={() => {}}
            defaultOpen={true}
          >
            <div style={{ marginBottom: '15px' }}>
              <div style={{ marginBottom: '8px', color: '#00ff00', fontWeight: 'bold' }}>
                Current: {timeScale.toFixed(2)}x
              </div>
              <label style={{ display: 'block', marginBottom: '5px', fontSize: '11px', color: '#aaa' }}>
                Precise Input (0.01 - 10000):
              </label>
              <input
                type="number"
                min="0.01"
                max="10000"
                step="0.001"
                value={timeScale}
                onChange={(e) => {
                  const val = parseFloat(e.target.value)
                  if (!isNaN(val) && val >= 0.01 && val <= 10000) {
                    onTimeScaleChange(val)
                  }
                }}
                style={{
                  width: '100%',
                  padding: '8px 12px',
                  background: 'rgba(255, 255, 255, 0.1)',
                  border: '1px solid rgba(0, 255, 0, 0.3)',
                  borderRadius: '4px',
                  color: 'white',
                  fontFamily: 'monospace',
                  fontSize: '14px'
                }}
              />
            </div>
          </CollapsiblePanel>

          {/* Trail Length Control */}
          <CollapsiblePanel 
            title="📜 Trail Length" 
            isOpen={true} 
            onToggle={() => {}}
          >
            <div style={{ marginBottom: '15px' }}>
              <div style={{ marginBottom: '8px', color: '#00ffff', fontWeight: 'bold' }}>
                {historyLength} points
              </div>
              <label style={{ display: 'block', marginBottom: '5px', fontSize: '11px', color: '#aaa' }}>
                Input (10 - 20000):
              </label>
              <input
                type="number"
                min="10"
                max="20000"
                value={historyLength}
                onChange={(e) => {
                  const val = parseInt(e.target.value)
                  if (!isNaN(val) && val >= 10 && val <= 20000) {
                    onHistoryLengthChange(val)
                  }
                }}
                style={{
                  width: '100%',
                  padding: '8px 12px',
                  background: 'rgba(255, 255, 255, 0.1)',
                  border: '1px solid rgba(0, 255, 255, 0.3)',
                  borderRadius: '4px',
                  color: 'white',
                  fontFamily: 'monospace',
                  fontSize: '14px'
                }}
              />
            </div>
          </CollapsiblePanel>

          {/* Prediction Length Control */}
          <CollapsiblePanel 
            title="🔮 Prediction Length" 
            isOpen={true} 
            onToggle={() => {}}
          >
            <div style={{ marginBottom: '15px' }}>
              <div style={{ marginBottom: '8px', color: '#ff00ff', fontWeight: 'bold' }}>
                {predictionLength} steps
              </div>
              <label style={{ display: 'block', marginBottom: '5px', fontSize: '11px', color: '#aaa' }}>
                Input (10 - 50000):
              </label>
              <input
                type="number"
                min="10"
                max="50000"
                value={predictionLength}
                onChange={(e) => {
                  const val = parseInt(e.target.value)
                  if (!isNaN(val) && val >= 10 && val <= 50000) {
                    onPredictionLengthChange(val)
                  }
                }}
                style={{
                  width: '100%',
                  padding: '8px 12px',
                  background: 'rgba(255, 255, 255, 0.1)',
                  border: '1px solid rgba(255, 0, 255, 0.3)',
                  borderRadius: '4px',
                  color: 'white',
                  fontFamily: 'monospace',
                  fontSize: '14px'
                }}
              />
            </div>
          </CollapsiblePanel>

          {/* Simulation Time */}
          <CollapsiblePanel 
            title="🕐 Simulation Time" 
            isOpen={false} 
            onToggle={() => {}}
          >
            <div style={{ padding: '10px', background: 'rgba(255, 255, 255, 0.05)', borderRadius: '4px' }}>
              <div style={{ fontSize: '16px', marginBottom: '8px' }}>
                {formatTime(simTime)}
              </div>
              <div style={{ fontSize: '11px', color: '#888' }}>
                {simTime.toFixed(2)} seconds
              </div>
            </div>
          </CollapsiblePanel>

          {/* Sub Steps Control */}
          <CollapsiblePanel 
            title="⚙️ Sub Steps" 
            isOpen={false} 
            onToggle={() => {}}
          >
            <div style={{ marginBottom: '15px' }}>
              <div style={{ marginBottom: '8px', color: '#ff8800', fontWeight: 'bold' }}>
                {subSteps} steps
              </div>
              <div style={{ fontSize: '11px', color: '#aaa', marginBottom: '8px' }}>
                Number of physics sub-steps per frame. Higher = more accurate but slower.
              </div>
              <label style={{ display: 'block', marginBottom: '5px', fontSize: '11px', color: '#aaa' }}>
                Input (1 - 100):
              </label>
              <input
                type="number"
                min="1"
                max="100"
                value={subSteps}
                onChange={(e) => {
                  const val = parseInt(e.target.value)
                  if (!isNaN(val) && val >= 1 && val <= 100) {
                    onSubStepsChange(val)
                  }
                }}
                style={{
                  width: '100%',
                  padding: '8px 12px',
                  background: 'rgba(255, 255, 255, 0.1)',
                  border: '1px solid rgba(255, 136, 0, 0.3)',
                  borderRadius: '4px',
                  color: 'white',
                  fontFamily: 'monospace',
                  fontSize: '14px'
                }}
              />
            </div>
          </CollapsiblePanel>

          {/* Prediction Step Size Control */}
          <CollapsiblePanel 
            title="📐 Prediction Step Size" 
            isOpen={false} 
            onToggle={() => {}}
          >
            <div style={{ marginBottom: '15px' }}>
              <div style={{ marginBottom: '8px', color: '#ff8800', fontWeight: 'bold' }}>
                {predictionStepSize.toFixed(0)} seconds
              </div>
              <div style={{ fontSize: '11px', color: '#aaa', marginBottom: '8px' }}>
                Time step for prediction trajectory calculation. Smaller = more accurate.
              </div>
              <label style={{ display: 'block', marginBottom: '5px', fontSize: '11px', color: '#aaa' }}>
                Input (1 - 8640000):
              </label>
              <input
                type="number"
                min="1"
                max="8640000"
                step="1"
                value={predictionStepSize}
                onChange={(e) => {
                  const val = parseFloat(e.target.value)
                  if (!isNaN(val) && val >= 1 && val <= 8640000) {
                    onPredictionStepSizeChange(val)
                  }
                }}
                style={{
                  width: '100%',
                  padding: '8px 12px',
                  background: 'rgba(255,255,255, 0.1)',
                  border: '1px solid rgba(255, 136, 0, 0.3)',
                  borderRadius: '4px',
                  color: 'white',
                  fontFamily: 'monospace',
                  fontSize: '14px'
                }}
              />
            </div>
          </CollapsiblePanel>

          {/* Camera Target */}
          <CollapsiblePanel 
            title="📷 Camera Follow" 
            isOpen={false} 
            onToggle={() => {}}
          >
            <div style={{ marginBottom: '15px' }}>
              <div style={{ marginBottom: '8px', color: '#888', fontSize: '11px' }}>
                Select object for camera to follow
              </div>
              <select
                value={cameraTarget ?? ''}
                onChange={(e) => {
                  const val = e.target.value
                  onCameraTargetChange(val === '' ? null : parseInt(val))
                }}
                style={{
                  width: '100%',
                  padding: '8px 12px',
                  background: '#1a1a1a',
                  border: '1px solid rgba(0, 255, 0, 0.3)',
                  borderRadius: '4px',
                  color: '#ffffff',
                  fontFamily: 'monospace',
                  fontSize: '12px'
                }}
              >
                <option value="" style={{color: '#888888'}}>None (Free Camera)</option>
                <option value="0" style={{color: '#ffd700'}}>Sun</option>
                <option value="1" style={{color: '#4169e1'}}>Earth</option>
                <option value="2" style={{color: '#c0c0c0'}}>Moon</option>
                <option value="3" style={{color: '#ff4444'}}>Spacecraft</option>
              </select>
            </div>
          </CollapsiblePanel>

          {/* Reference Frame */}
          <CollapsiblePanel 
            title="🌐 Reference Frame" 
            isOpen={false} 
            onToggle={() => {}}
          >
            <div style={{ marginBottom: '15px' }}>
              <div style={{ marginBottom: '8px', color: '#888', fontSize: '11px' }}>
                Coordinate system origin (target stays at 0,0,0)
              </div>
              <select
                value={referenceFrameTarget ?? ''}
                onChange={(e) => {
                  const val = e.target.value
                  onReferenceFrameChange(val === '' ? null : parseInt(val))
                }}
                style={{
                  width: '100%',
                  padding: '8px 12px',
                  background: '#1a1a1a',
                  border: '1px solid rgba(0, 255, 255, 0.3)',
                  borderRadius: '4px',
                  color: '#ffffff',
                  fontFamily: 'monospace',
                  fontSize: '12px'
                }}
              >
                <option value="" style={{color: '#888888'}}>World (Sun-centered)</option>
                <option value="0" style={{color: '#ffd700'}}>Sun</option>
                <option value="1" style={{color: '#4169e1'}}>Earth</option>
                <option value="2" style={{color: '#c0c0c0'}}>Moon</option>
                <option value="3" style={{color: '#ff4444'}}>Spacecraft</option>
              </select>
              <div style={{ 
                marginTop: '10px', 
                fontSize: '10px', 
                color: '#ff8800',
                padding: '8px',
                background: 'rgba(255, 136, 0, 0.1)',
                borderRadius: '4px'
              }}>
                ⚠️ Switching reference frame will shift all objects' positions
              </div>
            </div>
          </CollapsiblePanel>

          {/* Display Options */}
          <CollapsiblePanel 
            title="👁️ Display Options" 
            isOpen={false} 
            onToggle={() => {}}
          >
            <div style={{ marginBottom: '12px' }}>
              <label style={{ 
                display: 'flex', 
                alignItems: 'center',
                cursor: 'pointer',
                userSelect: 'none'
              }}>
                <input
                  type="checkbox"
                  checked={showLabels}
                  onChange={onToggleLabels}
                  style={{ marginRight: '8px', cursor: 'pointer' }}
                />
                <span>Show Object Labels</span>
              </label>
            </div>
          </CollapsiblePanel>

          {/* Celestial Bodies */}
          <div style={{ 
            color: '#ffd700', 
            fontWeight: 'bold', 
            marginBottom: '10px', 
            paddingBottom: '5px', 
            borderBottom: '1px solid rgba(255,255,255, 0.2)' 
          }}>
            🌍 Celestial Bodies
          </div>
          {CELESTIAL_BODIES.map(body => (
            <CollapsiblePanel 
              key={body.id}
              title={body.name}
              isOpen={body.id === 0}
              onToggle={() => {}}
              defaultOpen={body.id === 0}
            >
              <ObjectControlPanel
                object={body}
                data={bodyData.get(body.name) || null}
                showTrajectory={showTrajectories.get(body.id) || false}
                showPrediction={showPredictions.get(body.id) || false}
                onToggleTrajectory={() => onToggleTrajectory(body.id)}
                onTogglePrediction={() => onTogglePrediction(body.id)}
              />
            </CollapsiblePanel>
          ))}

          {/* Spacecraft */}
          <div style={{ 
            color: '#ff4444', 
            fontWeight: 'bold', 
            marginBottom: '10px', 
            marginTop: '20px',
            paddingBottom: '5px', 
            borderBottom: '1px solid rgba(255, 255, 255, 0.2)' 
          }}>
            🚀 Spacecraft
          </div>
          {SPACECRAFTS.map(craft => (
            <CollapsiblePanel 
              key={craft.id}
              title={craft.name}
              isOpen={true}
              onToggle={() => {}}
              defaultOpen={true}
            >
              <ObjectControlPanel
                object={craft}
                data={craftData.get(craft.name) || null}
                showTrajectory={showTrajectories.get(craft.id) || false}
                showPrediction={showPredictions.get(craft.id) || false}
                onToggleTrajectory={() => onToggleTrajectory(craft.id)}
                onTogglePrediction={() => onTogglePrediction(craft.id)}
              />
            </CollapsiblePanel>
          ))}
        </div>
      )}
    </div>
  )
}

// ==========================================
// Main App Component
// ==========================================

export default function App() {
  const [fps, setFps] = useState(0)
  const [initialized, setInitialized] = useState(false)
  const [isConsoleOpen, setIsConsoleOpen] = useState(true)
  const [timeScale, setTimeScale] = useState(5.0)
  const [simTime, setSimTime] = useState(0)
  const [bodyData, setBodyData] = useState<Map<string, BodyData>>(new Map())
  const [craftData, setCraftData] = useState<Map<string, CraftData>>(new Map())
  const [predictionLength, setPredictionLength] = useState(1000)
  const [historyLength, setHistoryLength] = useState(1000)
  const [subSteps, setSubSteps] = useState(10)
  const [predictionStepSize, setPredictionStepSize] = useState(86400)
  
  // Camera and reference frame controls
  const [cameraTarget, setCameraTarget] = useState<number | null>(null)
  const [referenceFrameTarget, setReferenceFrameTarget] = useState<number | null>(null)
  
  // Visibility controls for each object
  const [showTrajectories, setShowTrajectories] = useState<Map<number, boolean>>(new Map())
  const [showPredictions, setShowPredictions] = useState<Map<number, boolean>>(new Map())
  const [showLabels, setShowLabels] = useState(true)
  
  // Camera zoom distance
  const [zoomDistance, setZoomDistance] = useState(0)
  
  // Initialize visibility maps
  useEffect(() => {
    const trajMap = new Map<number, boolean>()
    const predMap = new Map<number, boolean>()
    
    // Default: show spacecraft trail and prediction, hide others
    SPACECRAFTS.forEach(craft => {
      trajMap.set(craft.id, true)
      predMap.set(craft.id, true)
    })
    CELESTIAL_BODIES.forEach(body => {
      trajMap.set(body.id, false)
      predMap.set(body.id, false)
    })
    
    setShowTrajectories(trajMap)
    setShowPredictions(predMap)
  }, [])
  
  // Handle visibility change
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden) {
        console.log('Page hidden - simulation continues running')
      } else {
        console.log('Page visible - resuming display')
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange)
  }, [])

  const handleBodyDataUpdate = (newData: BodyData[]) => {
    setBodyData(prev => {
      const updated = new Map(prev)
      newData.forEach(data => updated.set(data.name, data))
      return updated
    })
  }

  const handleCraftDataUpdate = (newData: CraftData[]) => {
    setCraftData(prev => {
      const updated = new Map(prev)
      newData.forEach(data => updated.set(data.name, data))
      return updated
    })
  }

  const handleToggleTrajectory = (id: number) => {
    setShowTrajectories(prev => {
      const updated = new Map(prev)
      updated.set(id, !updated.get(id))
      return updated
    })
  }

  const handleTogglePrediction = (id: number) => {
    setShowPredictions(prev => {
      const updated = new Map(prev)
      updated.set(id, !updated.get(id))
      return updated
    })
  }

  const handleSubStepsChange = (steps: number) => {
    setSubSteps(steps)
  }

  const handlePredictionStepSizeChange = (size: number) => {
    setPredictionStepSize(size)
  }
  
  return (
    <div style={{ width: '100vw', height: '100vh', margin: 0, overflow: 'hidden', position: 'relative', background: 'black' }}>
      {!initialized && (
        <div style={{
          position: 'absolute',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          color: 'white',
          fontSize: '24px',
          fontFamily: 'monospace',
          textAlign: 'center'
        }}>
          <div>Loading physics engine...</div>
          <div style={{ fontSize: '14px', color: '#888', marginTop: '10px' }}>Initializing WASM module</div>
        </div>
      )}
      <Canvas camera={{ position: [0, 300, 300], fov: 60 }}>
        <Universe 
          onFpsUpdate={setFps} 
          onInitialized={() => setInitialized(true)}
          timeScale={timeScale}
          onTimeUpdate={setSimTime}
          onBodyDataUpdate={handleBodyDataUpdate}
          onCraftDataUpdate={handleCraftDataUpdate}
          predictionLength={predictionLength}
          historyLength={historyLength}
          showTrajectories={showTrajectories}
          showPredictions={showPredictions}
          showLabels={showLabels}
          subSteps={subSteps}
          predictionStepSize={predictionStepSize}
          cameraTarget={cameraTarget}
          referenceFrameTarget={referenceFrameTarget}
          onZoomUpdate={setZoomDistance}
        />
      </Canvas>
      
      {/* FPS Display - Top Left */}
      {initialized && (
        <div style={{
          position: 'absolute',
          top: '10px',
          left: '10px',
          color: 'white',
          background: 'rgba(0,0,0,0.8)',
          padding: '12px',
          borderRadius: '8px',
          fontFamily: 'monospace',
          fontSize: '12px',
          pointerEvents: 'none',
          zIndex: 10,
          border: '1px solid rgba(0, 255, 0, 0.3)',
          boxShadow: '0 2px 10px rgba(0, 0, 0, 0.3)'
        }}>
          <div style={{ color: '#00ff00', fontWeight: 'bold', marginBottom: '5px' }}>
            📊 System Status
          </div>
          <div>FPS: {fps}</div>
          <div>Status: Running</div>
          <div>Zoom Distance: {zoomDistance.toFixed(2)}</div>
          <div>Bodies: {CELESTIAL_BODIES.length}</div>
          <div>Spacecraft: {SPACECRAFTS.length}</div>
        </div>
      )}

      {/* Console Panel - Top Right */}
      {initialized && (
        <ConsolePanel
          isOpen={isConsoleOpen}
          onToggle={() => setIsConsoleOpen(!isConsoleOpen)}
          timeScale={timeScale}
          onTimeScaleChange={setTimeScale}
          simTime={simTime}
          bodyData={bodyData}
          craftData={craftData}
          predictionLength={predictionLength}
          onPredictionLengthChange={setPredictionLength}
          historyLength={historyLength}
          onHistoryLengthChange={setHistoryLength}
          subSteps={subSteps}
          onSubStepsChange={handleSubStepsChange}
          predictionStepSize={predictionStepSize}
          onPredictionStepSizeChange={handlePredictionStepSizeChange}
          showTrajectories={showTrajectories}
          onToggleTrajectory={handleToggleTrajectory}
          showPredictions={showPredictions}
          onTogglePrediction={handleTogglePrediction}
          showLabels={showLabels}
          onToggleLabels={() => setShowLabels(!showLabels)}
          cameraTarget={cameraTarget}
          onCameraTargetChange={setCameraTarget}
          referenceFrameTarget={referenceFrameTarget}
          onReferenceFrameChange={setReferenceFrameTarget}
        />
      )}
    </div>
  )
}