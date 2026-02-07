use wasm_bindgen::prelude::*;
use js_sys::Float64Array;
use std::ops::{Add, Sub, Mul, AddAssign};

// ==========================================
// 基础数学结构
// ==========================================

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DVec3 {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

impl DVec3 {
    pub const ZERO: DVec3 = DVec3 { x: 0.0, y: 0.0, z: 0.0 };
    
    pub fn new(x: f64, y: f64, z: f64) -> Self {
        DVec3 { x, y, z }
    }

    #[inline]
    pub fn length_squared(self) -> f64 {
        self.x * self.x + self.y * self.y + self.z * self.z
    }

    #[inline]
    pub fn distance_to(self, other: DVec3) -> f64 {
        (self - other).length_squared().sqrt()
    }
}

// 运算符重载
impl Add for DVec3 {
    type Output = Self;
    fn add(self, other: Self) -> Self {
        DVec3 { x: self.x + other.x, y: self.y + other.y, z: self.z + other.z }
    }
}

impl Sub for DVec3 {
    type Output = Self;
    fn sub(self, other: Self) -> Self {
        DVec3 { x: self.x - other.x, y: self.y - other.y, z: self.z - other.z }
    }
}

impl Mul<f64> for DVec3 {
    type Output = Self;
    fn mul(self, scalar: f64) -> Self {
        DVec3 { x: self.x * scalar, y: self.y * scalar, z: self.z * scalar }
    }
}

impl AddAssign for DVec3 {
    fn add_assign(&mut self, other: Self) {
        *self = *self + other;
    }
}

// ==========================================
// 物理实体定义
// ==========================================

#[derive(Clone, Debug)]
pub struct CelestialBody {
    pub mass: f64,
    pub pos: DVec3,
    pub vel: DVec3,
    pub radius: f64,
    // 在不可变架构中，缓存加速度需要谨慎，
    // 这里我们每次重新计算，或者在返回新实例时计算。
    // 为了简化不可变逻辑，我们在计算过程中临时生成加速度向量。
}

impl CelestialBody {
    pub fn new(mass: f64, pos: DVec3, vel: DVec3, radius: f64) -> Self {
        CelestialBody { mass, pos, vel, radius }
    }
}

#[derive(Clone, Debug)]
pub struct Spacecraft {
    pub pos: DVec3,
    pub vel: DVec3,
    pub status: u8, // 0: active, 1: crashed
}

impl Spacecraft {
    pub fn new(pos: DVec3, vel: DVec3) -> Self {
        Spacecraft { pos, vel, status: 0 }
    }
}

// ==========================================
// 宇宙模拟器 (核心逻辑) - 不可变设计
// ==========================================

#[derive(Clone)]
pub struct Universe {
    bodies: Vec<CelestialBody>,
    crafts: Vec<Spacecraft>,
    g_const: f64,
    time: f64,
}

// Yoshida Constants
const YOSHIDA_W1: f64 = 1.3512071919596578;
const YOSHIDA_W0: f64 = -1.7024143839193153;

const C1: f64 = YOSHIDA_W1 / 2.0;
const C2: f64 = (YOSHIDA_W0 + YOSHIDA_W1) / 2.0;
const C3: f64 = C2;
const C4: f64 = C1;

const D1: f64 = YOSHIDA_W1;
const D2: f64 = YOSHIDA_W0;
const D3: f64 = YOSHIDA_W1;

impl Universe {
    pub fn new(g_const: f64) -> Self {
        Universe {
            bodies: Vec::new(),
            crafts: Vec::new(),
            g_const,
            time: 0.0,
        }
    }

    /// 纯函数：添加天体，返回新宇宙
    pub fn with_body(&self, body: CelestialBody) -> Self {
        let mut new_bodies = self.bodies.clone();
        new_bodies.push(body);
        Universe {
            bodies: new_bodies,
            ..self.clone()
        }
    }

    /// 纯函数：添加航天器，返回新宇宙
    pub fn with_craft(&self, craft: Spacecraft) -> Self {
        let mut new_crafts = self.crafts.clone();
        new_crafts.push(craft);
        Universe {
            crafts: new_crafts,
            ..self.clone()
        }
    }

    /// 纯函数：计算当前状态下所有天体的加速度
    fn calculate_body_accelerations(&self) -> Vec<DVec3> {
        let n = self.bodies.len();
        let mut accs = vec![DVec3::ZERO; n];
        
        for i in 0..n {
            for j in (i + 1)..n {
                let r_vec = self.bodies[j].pos - self.bodies[i].pos;
                let dist_sq = r_vec.length_squared();
                
                if dist_sq < 1.0 { continue; }
                
                let dist = dist_sq.sqrt();
                let f_mag = self.g_const / dist_sq;
                let f_vec = r_vec * (f_mag / dist);

                let acc_i = f_vec * self.bodies[j].mass;
                let acc_j = f_vec * (-self.bodies[i].mass); // 牛顿第三定律

                accs[i] += acc_i;
                accs[j] += acc_j;
            }
        }
        accs
    }

    /// 静态纯函数：计算特定位置的引力加速度
    fn calculate_gravity_at(bodies: &[CelestialBody], g_const: f64, pos: DVec3) -> DVec3 {
        let mut acc = DVec3::ZERO;
        for body in bodies {
            let r_vec = body.pos - pos;
            let dist_sq = r_vec.length_squared();
            if dist_sq > 1.0 {
                let dist = dist_sq.sqrt();
                let a_mag = g_const * body.mass / dist_sq;
                acc += r_vec * (a_mag / dist);
            }
        }
        acc
    }

    /// 纯函数：碰撞检测，返回更新状态后的 crafts 列表
    fn resolve_collisions(&self) -> Vec<Spacecraft> {
        self.crafts.iter().map(|craft| {
            if craft.status != 0 {
                return craft.clone();
            }
            
            let mut new_craft = craft.clone();
            for body in &self.bodies {
                if craft.pos.distance_to(body.pos) < body.radius {
                    new_craft.status = 1; // Crashed
                    new_craft.vel = DVec3::ZERO; // Stop moving
                    break;
                }
            }
            new_craft
        }).collect()
    }

    /// 纯函数：Drift 操作 (更新位置)，返回新宇宙
    fn drift(&self, dt: f64) -> Self {
        let new_bodies = self.bodies.iter().map(|b| CelestialBody {
            pos: b.pos + b.vel * dt,
            ..b.clone()
        }).collect();

        let new_crafts = self.crafts.iter().map(|c| {
            if c.status == 0 {
                Spacecraft {
                    pos: c.pos + c.vel * dt,
                    ..c.clone()
                }
            } else {
                c.clone()
            }
        }).collect();

        Universe {
            bodies: new_bodies,
            crafts: new_crafts,
            ..self.clone()
        }
    }

    /// 纯函数：Kick 操作 (更新速度)，返回新宇宙
    fn kick(&self, dt: f64) -> Self {
        // 1. 基于当前位置计算加速度
        let body_accs = self.calculate_body_accelerations();
        
        // 2. 更新天体速度
        let new_bodies: Vec<CelestialBody> = self.bodies.iter().enumerate().map(|(i, b)| {
            CelestialBody {
                vel: b.vel + body_accs[i] * dt,
                ..b.clone()
            }
        }).collect();

        // 3. 更新航天器速度
        // 注意：航天器受到的引力取决于天体的位置。
        // 在 Yoshida 算法中，此时天体位置已经在上一步 drift 中更新过了，所以直接用当前 bodies 即可。
        let g = self.g_const;
        let new_crafts = self.crafts.iter().map(|c| {
            if c.status == 0 {
                let acc = Self::calculate_gravity_at(&self.bodies, g, c.pos);
                Spacecraft {
                    vel: c.vel + acc * dt,
                    ..c.clone()
                }
            } else {
                c.clone()
            }
        }).collect();

        Universe {
            bodies: new_bodies,
            crafts: new_crafts,
            ..self.clone()
        }
    }

    /// 核心步进函数：执行 Yoshida 4阶积分，返回下一帧的宇宙状态
    pub fn step(&self, dt: f64) -> Self {
        // 链式调用产生新状态，完全不修改 self
        let u1 = self.drift(C1 * dt);
        let u2 = u1.kick(D1 * dt);
        
        let u3 = u2.drift(C2 * dt);
        let u4 = u3.kick(D2 * dt);
        
        let u5 = u4.drift(C3 * dt);
        let u6 = u5.kick(D3 * dt);
        
        let u7 = u6.drift(C4 * dt);

        // 处理碰撞并更新时间
        let final_crafts = u7.resolve_collisions();
        
        Universe {
            bodies: u7.bodies, // Move ownership
            crafts: final_crafts,
            g_const: self.g_const,
            time: self.time + dt,
        }
    }

    /// 纯函数：应用 Delta V，返回新宇宙
    pub fn with_impulse(&self, craft_idx: usize, dv: DVec3) -> Self {
        let mut new_crafts = self.crafts.clone();
        if let Some(craft) = new_crafts.get_mut(craft_idx) {
            craft.vel += dv;
        }
        Universe {
            crafts: new_crafts,
            ..self.clone()
        }
    }

    /// 纯函数：预测轨迹
    pub fn predict_trajectory(&self, craft_idx: usize, steps: usize, step_dt: f64) -> Vec<f64> {
        let mut trajectory = Vec::with_capacity(steps * 3);
        
        // 创建一个仅包含目标飞船的临时宇宙用于模拟
        // 这里必须 Clone，因为我们要模拟未来，不能影响当前 self
        let mut sim_u = self.clone();
        
        // 移除其他飞船以优化性能，只保留目标
        if let Some(target) = self.crafts.get(craft_idx) {
            sim_u.crafts = vec![target.clone()];
        } else {
            return trajectory;
        }

        for _ in 0..steps {
            // 推进模拟状态
            sim_u = sim_u.step(step_dt);
            
            if let Some(craft) = sim_u.crafts.first() {
                if craft.status != 0 { break; }
                trajectory.push(craft.pos.x);
                trajectory.push(craft.pos.y);
                trajectory.push(craft.pos.z);
            }
        }
        trajectory
    }
}

// ==========================================
// WASM 接口 (Interop Layer)
// ==========================================

#[wasm_bindgen]
pub struct UniverseWasm {
    // 依然持有 Universe，但 step 时会替换它
    universe: Universe,
}

#[wasm_bindgen]
impl UniverseWasm {
    #[wasm_bindgen(constructor)]
    pub fn new(g_const: f64) -> UniverseWasm {
        UniverseWasm {
            universe: Universe::new(g_const),
        }
    }

    #[wasm_bindgen]
    pub fn step(&mut self, dt: f64) {
        // 核心：使用不可变的 step 生成新状态，并替换旧状态
        self.universe = self.universe.step(dt);
    }

    #[wasm_bindgen]
    pub fn get_time(&self) -> f64 {
        self.universe.time
    }

    // --- 数据获取 (兼容 Float64Array) ---

    #[wasm_bindgen]
    pub fn get_all_bodies(&self) -> Float64Array {
        let mut data = Vec::with_capacity(self.universe.bodies.len() * 6);
        for body in &self.universe.bodies {
            data.push(body.pos.x); data.push(body.pos.y); data.push(body.pos.z);
            data.push(body.vel.x); data.push(body.vel.y); data.push(body.vel.z);
        }
        unsafe { Float64Array::view(&data) }.slice(0, data.len() as u32)
        // 注意：view 是 unsafe 的，为了安全返回拷贝，这里用 slice 或者是 from
        // 更安全的写法：
        // Float64Array::from(&data[..])
    }

    #[wasm_bindgen]
    pub fn get_bodies_count(&self) -> usize {
        self.universe.bodies.len()
    }

    #[wasm_bindgen]
    pub fn get_body_pos(&self, idx: usize) -> Option<Vec<f64>> {
        self.universe.bodies.get(idx).map(|b| vec![b.pos.x, b.pos.y, b.pos.z])
    }

    #[wasm_bindgen]
    pub fn get_body_vel(&self, idx: usize) -> Option<Vec<f64>> {
        self.universe.bodies.get(idx).map(|b| vec![b.vel.x, b.vel.y, b.vel.z])
    }

    #[wasm_bindgen]
    pub fn get_crafts_count(&self) -> usize {
        self.universe.crafts.len()
    }

    #[wasm_bindgen]
    pub fn get_craft_pos(&self, idx: usize) -> Option<Vec<f64>> {
        self.universe.crafts.get(idx).map(|c| vec![c.pos.x, c.pos.y, c.pos.z])
    }

    #[wasm_bindgen]
    pub fn get_craft_vel(&self, idx: usize) -> Option<Vec<f64>> {
        self.universe.crafts.get(idx).map(|c| vec![c.vel.x, c.vel.y, c.vel.z])
    }

    #[wasm_bindgen]
    pub fn get_craft_status(&self, idx: usize) -> u8 {
        self.universe.crafts.get(idx).map_or(0, |c| c.status)
    }

    #[wasm_bindgen]
    pub fn predict_trajectory(&self, craft_idx: usize, steps: usize, step_dt: f64) -> Vec<f64> {
        self.universe.predict_trajectory(craft_idx, steps, step_dt)
    }

    // --- 写入接口 ---

    #[wasm_bindgen]
    pub fn add_celestial_body(
        &mut self,
        _id: u32, // 保留参数位置但不使用
        mass: f64,
        x: f64, y: f64, z: f64,
        vx: f64, vy: f64, vz: f64,
        radius: f64,
    ) {
        let body = CelestialBody::new(
            mass,
            DVec3::new(x, y, z),
            DVec3::new(vx, vy, vz),
            radius,
        );
        // 替换为包含新天体的新宇宙
        self.universe = self.universe.with_body(body);
    }

    #[wasm_bindgen]
    pub fn add_spacecraft(
        &mut self,
        _id: u32, // 保留参数位置但不使用
        x: f64, y: f64, z: f64,
        vx: f64, vy: f64, vz: f64,
    ) {
        let craft = Spacecraft::new(
            DVec3::new(x, y, z),
            DVec3::new(vx, vy, vz),
        );
        // 替换为包含新飞船的新宇宙
        self.universe = self.universe.with_craft(craft);
    }

    #[wasm_bindgen]
    pub fn apply_craft_delta_v(&mut self, craft_idx: usize, dv_x: f64, dv_y: f64, dv_z: f64) {
        // 生成一个应用了冲量的新宇宙并替换
        self.universe = self.universe.with_impulse(craft_idx, DVec3::new(dv_x, dv_y, dv_z));
    }
}