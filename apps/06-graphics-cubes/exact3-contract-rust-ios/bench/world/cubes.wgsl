// Instanced rotating, directional-lit 3D cubes shader (AppBench 06-graphics-cubes).

struct Uniforms {
    view_proj: mat4x4<f32>,
    time: f32,
    _pad0: f32,
    _pad1: f32,
    _pad2: f32,
};

struct InstanceData {
    off_wx: vec4<f32>,
    col_wy: vec4<f32>,
};

@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var<storage, read> instances: array<InstanceData>;

struct VOut {
    @builtin(position) pos: vec4<f32>,
    @location(0) normal: vec3<f32>,
    @location(1) color: vec3<f32>,
};

fn rot_xy(ax: f32, ay: f32) -> mat3x3<f32> {
    let cx = cos(ax);
    let sx = sin(ax);
    let cy = cos(ay);
    let sy = sin(ay);
    let rx = mat3x3<f32>(
        vec3<f32>(1.0, 0.0, 0.0),
        vec3<f32>(0.0, cx, sx),
        vec3<f32>(0.0, -sx, cx),
    );
    let ry = mat3x3<f32>(
        vec3<f32>(cy, 0.0, -sy),
        vec3<f32>(0.0, 1.0, 0.0),
        vec3<f32>(sy, 0.0, cy),
    );
    return ry * rx;
}

@vertex fn vs_main(
    @location(0) pos: vec3<f32>,
    @location(1) norm: vec3<f32>,
    @builtin(instance_index) iid: u32,
) -> VOut {
    let inst = instances[iid];
    let r = rot_xy(u.time * inst.off_wx.w, u.time * inst.col_wy.w);
    let world_pos = r * pos + inst.off_wx.xyz;
    let world_norm = normalize(r * norm);
    var out: VOut;
    out.pos = u.view_proj * vec4<f32>(world_pos, 1.0);
    out.normal = world_norm;
    out.color = inst.col_wy.rgb;
    return out;
}

@fragment fn fs_main(v: VOut) -> @location(0) vec4<f32> {
    let l = normalize(vec3<f32>(0.5, 0.8, -0.6));
    let ndl = max(dot(normalize(v.normal), l), 0.0);
    let lit = v.color * (0.25 + 0.75 * ndl);
    return vec4<f32>(lit, 1.0);
}
