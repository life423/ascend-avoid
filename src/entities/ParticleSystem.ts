/**
 * Particle system with object pooling for efficient memory usage and rendering.
 * Uses a pool of pre-allocated particle objects to minimize garbage collection.
 * Converted to TypeScript and moved to entities/ directory.
 */
import { requireContext2D } from '../render/browserRendering'

// Define interfaces for the particle system
interface ParticleSystemOptions {
    canvas: HTMLCanvasElement
    poolSize?: number
    maxParticles?: number
}

interface Particle {
    x: number
    y: number
    size: number
    color: string
    vx: number
    vy: number
    alpha: number
    life: number
    maxLife?: number
    gravity?: number
    active: boolean
}

interface ParticleStats {
    activeParticles: number
    poolSize: number
    totalAllocated: number
    maxParticles: number
    utilizationPercent: number
}

interface ParticleBurstOptions {
    x: number
    y: number
    count?: number
    color?: string | ((index: number, total: number) => string)
    minSize?: number
    maxSize?: number
    minLife?: number
    maxLife?: number
    minVelocity?: number
    maxVelocity?: number
    gravity?: number
}

export default class ParticleSystem {
    private canvas: HTMLCanvasElement
    private ctx: CanvasRenderingContext2D

    // Pool settings
    private poolSize: number
    private maxParticles: number

    // Particle storage
    private particlePool: Particle[]
    private activeParticles: Particle[]

    /**
     * Create a new particle system
     * @param options - Configuration options
     */
    constructor(options: ParticleSystemOptions) {
        this.canvas = options.canvas
        this.ctx = requireContext2D(this.canvas)

        // Pool settings
        this.poolSize = options.poolSize || 200
        this.maxParticles = options.maxParticles || 500

        // Particle storage
        this.particlePool = []
        this.activeParticles = []

        // Pre-allocate particle objects
        this.initializePool()
    }

    /**
     * Initialize the particle pool
     */
    private initializePool(): void {
        for (let i = 0; i < this.poolSize; i++) {
            this.particlePool.push(this.createParticle())
        }
    }

    /**
     * Create a new particle object with default values
     * @returns A new particle object
     */
    private createParticle(): Particle {
        return {
            x: 0,
            y: 0,
            size: 0,
            color: '',
            vx: 0,
            vy: 0,
            alpha: 1,
            life: 0,
            active: false,
        }
    }

    /**
     * Get a particle from the pool or create a new one if needed
     * @returns A particle object ready for use
     */
    private getParticle(): Particle {
        // Reuse the oldest active particle first when the effect is at capacity.
        const oldest = this.activeParticles.length >= this.maxParticles ? this.activeParticles.shift() : undefined
        if (oldest) {
            this.resetParticle(oldest)
            return oldest
        }
        return this.particlePool.pop() ?? this.createParticle()
    }

    /**
     * Return a particle to the pool
     * @param particle - The particle to recycle
     */
    private recycleParticle(particle: Particle): void {
        this.resetParticle(particle)
        this.particlePool.push(particle)
    }

    /**
     * Reset a particle to its initial state
     * @param particle - The particle to reset
     */
    private resetParticle(particle: Particle): void {
        particle.x = 0
        particle.y = 0
        particle.size = 0
        particle.color = ''
        particle.vx = 0
        particle.vy = 0
        particle.alpha = 1
        particle.life = 0
        particle.active = false

        // Clear optional properties
        delete particle.maxLife
        delete particle.gravity
    }

    /**
     * Create a burst of particles at a specific location
     * @param options - Particle burst options
     */
    createBurst(options: ParticleBurstOptions): void {
        const count = options.count || 20
        const minSize = options.minSize || 2
        const maxSize = options.maxSize || 5
        const minLife = options.minLife || 20
        const maxLife = options.maxLife || 50
        const minVelocity = options.minVelocity || 2
        const maxVelocity = options.maxVelocity || 5

        for (let i = 0; i < count; i++) {
            // Get particle from pool
            const particle = this.getParticle()

            // Set particle properties
            particle.x = options.x
            particle.y = options.y
            particle.size = Math.random() * (maxSize - minSize) + minSize

            // Handle color (string or function)
            if (typeof options.color === 'function') {
                particle.color = options.color(i, count)
            } else {
                particle.color =
                    options.color || `hsl(${Math.random() * 360}, 100%, 70%)`
            }

            // Set velocity (radial burst)
            const angle = Math.random() * Math.PI * 2 // Random angle
            const velocity =
                Math.random() * (maxVelocity - minVelocity) + minVelocity
            particle.vx = Math.cos(angle) * velocity
            particle.vy = Math.sin(angle) * velocity

            // Set other properties
            particle.alpha = 1
            particle.life = Math.random() * (maxLife - minLife) + minLife
            particle.maxLife = particle.life // Store for alpha calculation
            particle.gravity =
                options.gravity !== undefined ? options.gravity : 0.2
            particle.active = true

            // Add to active particles
            this.activeParticles.push(particle)
        }
    }

    /**
     * Create a specific pattern of particles (e.g., celebration effect)
     * @param options - Same as createBurst, with additional pattern settings
     */
    createCelebration(options: ParticleBurstOptions): void {
        this.createBurst({
            ...options,
            // For celebration, override with these settings
            gravity: -0.05, // Particles rise up
            color: (_i: number, _total: number): string =>
                `hsl(${Math.random() * 60 + 180}, 100%, 70%)`,
            minVelocity: 1,
            maxVelocity: 3,
        })
    }

    /**
     * Update particle positions and lifecycle with time-based physics
     * @param deltaTime - Time in seconds since last update
     */
    update(deltaTime: number): void {
        // Scale for consistent simulation regardless of frame rate (target: 60fps)
        const timeScale = deltaTime * 60

        for (let i = this.activeParticles.length - 1; i >= 0; i--) {
            const p = this.activeParticles[i]

            // Update position with velocity
            p.x += p.vx * timeScale
            p.y += p.vy * timeScale

            // Apply gravity if defined
            if (p.gravity !== undefined) {
                p.vy += p.gravity * timeScale
            }

            // Calculate alpha based on remaining life
            if (p.maxLife !== undefined) {
                p.alpha = p.life / p.maxLife
            }

            // Reduce life with time scaling
            p.life -= timeScale

            // Check if particle is dead
            if (p.life <= 0) {
                // Remove from active particles
                const deadParticle = this.activeParticles.splice(i, 1)[0]
                // Return to pool
                this.recycleParticle(deadParticle)
            }
        }
    }

    /**
     * Draw all active particles
     */
    draw(): void {
        // Skip drawing if no active particles
        if (this.activeParticles.length === 0) return

        for (const p of this.activeParticles) {
            // Set transparency
            this.ctx.globalAlpha = p.alpha
            this.ctx.fillStyle = p.color

            // Draw particle (circle)
            this.ctx.beginPath()
            this.ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2)
            this.ctx.fill()
        }

        // Reset global alpha
        this.ctx.globalAlpha = 1
    }

    /**
     * Set the maximum number of particles based on device capability
     * @param maxParticles - New maximum particles limit
     * @returns The new maximum particles limit
     */
    setMaxParticles(maxParticles: number): number {
        // Update the maximum
        this.maxParticles = maxParticles

        // Recycle the oldest effects first when the particle budget drops.
        while (this.activeParticles.length > this.maxParticles) {
            const oldest = this.activeParticles.shift()
            if (!oldest) break
            this.recycleParticle(oldest)
        }

        // Adjust pool size to match the new maximum (with some buffer)
        const targetPoolSize = Math.min(this.maxParticles, 200)

        // If we have too few particles in the pool, create more
        if (this.particlePool.length < targetPoolSize) {
            const additionalCount = targetPoolSize - this.particlePool.length
            for (let i = 0; i < additionalCount; i++) {
                this.particlePool.push(this.createParticle())
            }
        }
        // If we have too many particles in the pool, remove some
        else if (this.particlePool.length > targetPoolSize * 1.5) {
            this.particlePool.length = targetPoolSize
        }

        return this.maxParticles
    }

    /**
     * Get current system stats
     * @returns Stats about particle count, pool usage, etc.
     */
    getStats(): ParticleStats {
        return {
            activeParticles: this.activeParticles.length,
            poolSize: this.particlePool.length,
            totalAllocated:
                this.activeParticles.length + this.particlePool.length,
            maxParticles: this.maxParticles,
            utilizationPercent: Math.round(
                (this.activeParticles.length / this.maxParticles) * 100
            ),
        }
    }

    /**
     * Clear all active particles
     */
    clear(): void {
        // Recycle all active particles back to the pool
        for (let particle = this.activeParticles.pop(); particle; particle = this.activeParticles.pop()) {
            this.recycleParticle(particle)
        }
    }

    /**
     * Clean up resources
     */
    dispose(): void {
        this.clear()
        this.activeParticles = []
        this.particlePool = []
    }
}
