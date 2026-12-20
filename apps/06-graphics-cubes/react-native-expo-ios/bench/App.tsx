import React, { useRef, useState } from "react";
import { Pressable, SafeAreaView, StyleSheet, Text, View } from "react-native";
import { GLView, ExpoWebGLRenderingContext } from "expo-gl";

const PALETTE = [
  [0xEF/255, 0x47/255, 0x6F/255], [0xF7/255, 0x8C/255, 0x6B/255],
  [0xFF/255, 0xD1/255, 0x66/255], [0x06/255, 0xD6/255, 0xA0/255],
  [0x11/255, 0x8A/255, 0xB2/255], [0x83/255, 0x38/255, 0xEC/255],
  [0xFF/255, 0x5C/255, 0xA8/255], [0x3A/255, 0x86/255, 0xFF/255],
];

const VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNorm;
layout(location=2) in vec4 aOffWx;
layout(location=3) in vec4 aColWy;
uniform mat4 uViewProj;
uniform float uTime;
out vec3 vNorm;
out vec3 vCol;
mat3 rotXY(float ax, float ay) {
  float cx = cos(ax), sx = sin(ax), cy = cos(ay), sy = sin(ay);
  mat3 rx = mat3(1.0, 0.0, 0.0, 0.0, cx, sx, 0.0, -sx, cx);
  mat3 ry = mat3(cy, 0.0, -sy, 0.0, 1.0, 0.0, sy, 0.0, cy);
  return ry * rx;
}
void main() {
  mat3 r = rotXY(uTime * aOffWx.w, uTime * aColWy.w);
  gl_Position = uViewProj * vec4(r * aPos + aOffWx.xyz, 1.0);
  vNorm = normalize(r * aNorm);
  vCol = aColWy.rgb;
}`;

const FS = `#version 300 es
precision highp float;
in vec3 vNorm;
in vec3 vCol;
out vec4 fragColor;
void main() {
  vec3 L = normalize(vec3(0.5, 0.8, -0.6));
  float ndl = max(dot(normalize(vNorm), L), 0.0);
  fragColor = vec4(vCol * (0.25 + 0.75 * ndl), 1.0);
}`;

function makeCubeVerts(): Float32Array {
  const faces: [number[], number[][]][] = [
    [[0,0,1],  [[-0.5,-0.5,0.5],[0.5,-0.5,0.5],[0.5,0.5,0.5],[-0.5,0.5,0.5]]],
    [[0,0,-1], [[0.5,-0.5,-0.5],[-0.5,-0.5,-0.5],[-0.5,0.5,-0.5],[0.5,0.5,-0.5]]],
    [[1,0,0],  [[0.5,-0.5,0.5],[0.5,-0.5,-0.5],[0.5,0.5,-0.5],[0.5,0.5,0.5]]],
    [[-1,0,0], [[-0.5,-0.5,-0.5],[-0.5,-0.5,0.5],[-0.5,0.5,0.5],[-0.5,0.5,-0.5]]],
    [[0,1,0],  [[-0.5,0.5,0.5],[0.5,0.5,0.5],[0.5,0.5,-0.5],[-0.5,0.5,-0.5]]],
    [[0,-1,0], [[-0.5,-0.5,-0.5],[0.5,-0.5,-0.5],[0.5,-0.5,0.5],[-0.5,-0.5,0.5]]],
  ];
  const out: number[] = [];
  for (const [n, q] of faces) {
    for (const idx of [0,1,2,0,2,3]) out.push(...q[idx], ...n);
  }
  return new Float32Array(out);
}

function makeInstances(n: number): Float32Array {
  const side = Math.max(1, Math.ceil(Math.cbrt(n)));
  const half = (side - 1) * 0.5;
  const arr = new Float32Array(n * 8);
  for (let i = 0; i < n; i++) {
    const gx = i % side, gy = Math.floor(i / side) % side, gz = Math.floor(i / (side * side));
    const c = PALETTE[i & 7];
    const base = i * 8;
    arr[base] = (gx - half) * 2.4;
    arr[base+1] = (gy - half) * 2.4;
    arr[base+2] = (gz - half) * 2.4;
    arr[base+3] = 0.6 + (i % 7) * 0.17;
    arr[base+4] = c[0];
    arr[base+5] = c[1];
    arr[base+6] = c[2];
    arr[base+7] = 0.8 + (i % 5) * 0.21;
  }
  return arr;
}

function perspective(fovY: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1.0 / Math.tan(fovY * 0.5);
  const nf = 1 / (near - far);
  return new Float32Array([
    f / Math.max(0.1, aspect), 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, (2 * far * near) * nf, 0,
  ]);
}

function mul4(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c*4+r] = a[r]*b[c*4] + a[4+r]*b[c*4+1] + a[8+r]*b[c*4+2] + a[12+r]*b[c*4+3];
    }
  }
  return out;
}

export default function App() {
  const [count, setCount] = useState(1000);
  const countRef = useRef(1000);
  const instBufRef = useRef<WebGLBuffer | null>(null);
  const glRef = useRef<ExpoWebGLRenderingContext | null>(null);

  const pick = (n: number) => {
    setCount(n);
    countRef.current = n;
    const gl = glRef.current;
    if (gl && instBufRef.current) {
      gl.bindBuffer(gl.ARRAY_BUFFER, instBufRef.current);
      gl.bufferData(gl.ARRAY_BUFFER, makeInstances(n), gl.STATIC_DRAW);
    }
  };

  const onContextCreate = (gl: ExpoWebGLRenderingContext) => {
    glRef.current = gl;
    const vs = gl.createShader(gl.VERTEX_SHADER)!;
    gl.shaderSource(vs, VS); gl.compileShader(vs);
    const fs = gl.createShader(gl.FRAGMENT_SHADER)!;
    gl.shaderSource(fs, FS); gl.compileShader(fs);
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    gl.useProgram(prog);

    const vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, makeCubeVerts(), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);

    const ibo = gl.createBuffer()!;
    instBufRef.current = ibo;
    gl.bindBuffer(gl.ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ARRAY_BUFFER, makeInstances(countRef.current), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 0);
    gl.vertexAttribDivisor(2, 1);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 32, 16);
    gl.vertexAttribDivisor(3, 1);

    const uVP = gl.getUniformLocation(prog, "uViewProj");
    const uTime = gl.getUniformLocation(prog, "uTime");

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    const t0 = Date.now();

    const loop = () => {
      const t = (Date.now() - t0) * 0.001;
      const n = countRef.current;
      const side = Math.max(1, Math.ceil(Math.cbrt(n)));
      const camDist = side * 2.4 * 1.45 + 6.0;
      const aspect = gl.drawingBufferWidth / Math.max(1, gl.drawingBufferHeight);
      const proj = perspective(50 * Math.PI / 180, aspect, 0.1, 500);
      const cy = Math.cos(t * 0.25), sy = Math.sin(t * 0.25);
      const view = new Float32Array([
        cy, 0, -sy, 0,
        0, 1, 0, 0,
        sy, 0, cy, 0,
        0, 0, -camDist, 1,
      ]);
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.clearColor(0.05, 0.07, 0.11, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix4fv(uVP, false, mul4(proj, view));
      gl.uniform1f(uTime, t);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, n);
      gl.endFrameEXP();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  };

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.title}>{`Expo GL · ${count}`}</Text>
        {[250, 1000, 2500, 5000].map((n) => (
          <Pressable key={n} onPress={() => pick(n)} style={styles.btn}>
            <Text style={styles.btnText}>{String(n)}</Text>
          </Pressable>
        ))}
      </View>
      <GLView testID="cubes-canvas" style={{ flex: 1 }} onContextCreate={onContextCreate} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#0D121C" },
  header: { height: 48, paddingHorizontal: 12, backgroundColor: "#141418", flexDirection: "row", alignItems: "center", gap: 6 },
  title: { fontSize: 13, fontWeight: "700", color: "#FFFFFF", width: 135 },
  btn: { flex: 1, height: 32, backgroundColor: "#383842", borderRadius: 6, alignItems: "center", justifyContent: "center" },
  btnText: { fontSize: 12, fontWeight: "600", color: "#FFFFFF" },
});
