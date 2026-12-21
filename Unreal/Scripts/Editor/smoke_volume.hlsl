// Distances are in metres, relative to the fire. Only the inside faces draw.
// Trace back from the exit to the four sloping sides, ground or top.
float3 eye = EyeCm * 0.01;
float3 exitPos = ExitCm * 0.01;
float farDist = max(length(eye - exitPos), 0.0001);
float3 view = (eye - exitPos) / farDist;
float2 slope = 0.75 * HalfTop.xy / PlumeH;
float2 halfSize = 0.25 * HalfTop.xy + slope * exitPos.z;
float4 room = halfSize.xyxy - float4(exitPos.xy, -exitPos.xy);
float4 rate = float4(view.xy, -view.xy) - slope.xyxy * view.z;
float4 hit = max(room, 0.0001) / max(rate, 1e-8);
float entry = min(min(hit.x, hit.y), min(hit.z, hit.w));
float cap = view.z > 0.0 ? PlumeH - exitPos.z : exitPos.z;
entry = min(min(entry, farDist), max(cap, 0.0) / max(abs(view.z), 1e-8));
// Scene and pixel depths are both view-space Z. Their ratio clips the ray
// to opaque roofs, terrain and foliage even when the exit itself is hidden.
float stop = farDist * saturate(1.0 - DepthRatio);
if (entry <= stop) return float4(0, 0, 0, 0);

// RG and BA store adjacent Z planes. One filtered lookup per noise octave.
struct Lattice3D
{
    float2 field(Texture2D lut, SamplerState smp, float3 p)
    {
        float3 cell = floor(p);
        float3 f = frac(p);
        f = f*f*(3.0 - 2.0*f);
        float2 uv = (cell.xy + cell.z * float2(37, 83) + f.xy + 0.5) / 256.0;
        float4 v = lut.SampleLevel(smp, uv, 0);
        return 2.0 * lerp(v.rg, v.ba, f.z) - 1.0;
    }
};
Lattice3D flow;
float3 sun = normalize(SunDir);
if (sun.z < 0.0) sun = -sun;
float phase = 0.15 + 0.85 * pow(saturate(dot(-view, sun)), 4.0);
float3 seedOffset = Seed * float3(3.12, 0.41, 1.86);
float rise = TimeS * (2.6 + 0.9 * frac(Seed));
float3 scatter = 0.0;
float trans = 1.0;
// Fewer samples when the plume spans only a small part of the scene.
int steps = 20 - int(6.0 * smoothstep(380.0, 740.0, length(eye)));
float ds = (entry - stop) / steps;
[loop]
for (int j = 0; j < steps; ++j)
{
    float3 p = exitPos + view * (entry - (j + 0.5) * ds);
    float h = saturate(p.z / PlumeH);
    float radius = lerp(RootRadius, TipRadius, h);
    float2 offset = p.xy - Drift.xy * h * (0.12 + 0.88 * h);
    float lateral = dot(offset, offset) / (radius * radius);
    if (lateral > 2.7) continue;
    float wave = (p.z - 0.44 * rise) / (6.5 + 0.4 * RootRadius);
    float2 bend = 0.28 * sin(wave * float2(0.67, 0.94) + Seed)
                + 0.13 * sin(wave * float2(1.62, 1.39) - Seed * 2.17);
    float2 q = offset / radius - smoothstep(0.0, 0.34, h) * bend;

    // Carry the turbulence along the wind-bent axis. Distort each smaller
    // eddy by the larger ones so the boundary rolls into ragged filaments.
    float3 u = float3(offset, p.z - rise) / (10.0 + RootRadius) + seedOffset;
    float2 a = flow.field(Lattice, LatticeSampler, u);
    float3 v = u * 2.14 + 0.72 * a.xyx;
    float2 b = flow.field(Lattice, LatticeSampler, v);
    float3 w = v * 2.09 + 0.53 * b.yxx;
    float2 c = flow.field(Lattice, LatticeSampler, w);
    float2 d = flow.field(Lattice, LatticeSampler, w * 2.23 + 0.42 * c.xyy);
    float2 e = flow.field(Lattice, LatticeSampler, w * 4.41 + 0.34 * d.yxx);
    q += 0.41 * a + 0.25 * b + 0.12 * c;
    float mass = 0.47*b.y + 0.34*c.x + 0.22*d.y + 0.12*e.x;
    float r2 = dot(q, q);
    float body = smoothstep(-0.34, 0.72, 0.88 - r2 + mass);
    body *= saturate(0.68 + 0.58*a.y + mass);
    // Keep a continuous inner stream even when the turbulent folds pull apart.
    body = max(body, 0.22 * (1.0 - smoothstep(0.0, 0.55, r2)));
    body *= 1.0 - smoothstep(1.85, 2.7, lateral);
    float fade = smoothstep(0.012, 0.115, h) * (1.0 - smoothstep(0.17, 1.0, h));
    float extinction = Density * fade * body;
    float alpha = 1.0 - exp(-extinction * ds / radius);

    // Approximate the optical path to the sun through the local section.
    // Short sunward chords transmit amber light. The near side stays sooty.
    float along = dot(q, sun.xy);
    float chord = max(0.0, sqrt(saturate(1.0 - r2 + along*along)) - along);
    float sunlight = exp(-chord * (0.65 + 2.0 * extinction)) * phase;
    float3 light = float3(0.022, 0.018, 0.022) + float3(0.91, 0.38, 0.12) * sunlight;
    light += float3(2.35, 0.425, 0.045) * exp(-p.z / (1.43 * RootRadius));
    scatter += trans * alpha * light;
    trans *= 1.0 - alpha;
}
// BLEND_TRANSLUCENT expects straight colour.
return float4(scatter / max(1.0 - trans, 1e-5), 1.0 - trans);
