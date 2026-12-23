// 通し版から直接、平地の規則だけを採取する。位置は cm、向きは北から東へ正、顔だけは左が正。
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createPersonState, resetPerson, stepPerson } from '../../dist/valley/kamakura-people.js';

export const destination = new URL('../Zanka/Source/Zanka/Private/Tests/ZankaPeopleGolden.inl', import.meta.url);
const clips = {
	Casual_Walk: 'Walk', CMU_Run: 'Run', Long_Breathe_and_Look_Around: 'Look', Stand_and_Chat: 'Chat',
	Talk_with_Hands_Open: 'Talk', Formal_Bow: 'Bow', Wave_One_Hand: 'Wave', Pull_Radish: 'Pull',
	Male_Bend_Over_Pick_Up: 'Bend', Sit_Cross_Legged_on_Floor: 'Sit',
};
const straight = [[0, 0], [1530, 0]];
const cases = [
	['walk', 'walker', 24, { path: straight, phase: 1.1 }],
	['run', 'child', 18, { path: [[0, 0], [0, -975]] }],
	['talk', 'chat'], ['chat', 'chat', 18, { variant: 1 }], ['temple', 'worshipper'],
	['bend', 'farmer'], ['pull', 'farmer', 18, { variant: 1 }],
	['beach', 'shore'], ['harbor', 'shore', 18, { harbor: true, variant: 1 }],
	['seat', 'sitter', 10, { hero: [240, -600], go: [0, 120] }],
	['bow-again', 'chat', 37, { hero: [800, 60], go: [-120, 0], stop: 5 }],
	['wave', 'child', 7, { path: straight, hero: [900, 80], go: [-100, 0] }],
	['sword', 'chat', 11, { hero: [800, 110], go: [-180, 0], drawn: true }],
	['blocked', 'walker', 12, { path: straight, wall: 1010 }],
	['journey', 'traveller', 19, { path: [[0, 0], [713, 0], [1073, 480], [1073, 889]], speed: 95, start: 154, side: -52 }],
];
const deg = r => r * 180 / Math.PI;
const n = value => String(+value.toFixed(5));
const vec = ([x, y]) => `FVector2D(${n(x)}, ${n(y)})`;
function record([name, role, seconds = 18, options = {}]) {
	const { hero = [10000, 10000], go = [0, 0], stop = seconds, drawn = false, wall = 1e6,
		path = [], phase = .75, variant = 0, harbor = false, start = 0, side = 0, speed = 0 } = options;
	let distance = 0;
	const route = path.map(([north, east], i) => {
		if (i) distance += Math.hypot(north - path[i - 1][0], east - path[i - 1][1]);
		return { x: east / 100, z: -north / 100, d: distance / 100 };
	});
	const spot = { role, phase, variant, harborShore: harbor, route: path.length ? route : null,
		x: 0, z: role === 'walker' ? -distance / 200 : 0, yaw: 0, length: distance / 100,
		flight: role === 'traveller', speed: speed / 100, s0: start / 100, side: side / 100 };
	const state = resetPerson(createPersonState(), spot);
	const site = { terrain: { heightAt: () => 0 }, ground: (_x, z) => -z * 100 <= wall };
	const rows = [];
	for (let i = 1; i <= seconds * 30; ++i) {
		const time = i / 30, t = Math.min(stop, time);
		const player = { x: (hero[1] + go[1] * t) / 100, z: -(hero[0] + go[0] * t) / 100 };
		stepPerson(state, player, drawn, time, 1 / 30, site, false);
		if (i % 15) continue;
		if (!clips[state.clip]) throw new Error(state.clip);
		const values = [-state.z * 100, state.x * 100, -deg(state.yaw), deg(state.head)];
		rows.push(`{${values.map(n).join(', ')}, C::${clips[state.clip]}}`);
	}
	const points = path.map(([x, y]) => `FVector(${x}, ${y}, 0.)`);
	return [
		`\t{TEXT("${name}"), R::${role[0].toUpperCase() + role.slice(1)}, ${variant}, ${phase}, ${harbor}, ${start}, ${side}, ${speed},`,
		`\t\t${vec(hero)}, ${vec(go)}, ${stop}, ${drawn}, ${wall}, {${points.join(', ')}}, {`,
		...rows.flatMap((row, i) => i % 3 ? [] : [`\t\t\t${rows.slice(i, i + 3).join(', ')},`]),
		'\t\t}},',
	].join('\n');
}
export function golden() {
	return ['// Unreal/Studio/people-golden.mjs から生成。直接編集しない。', ...cases.map(record), ''].join('\n');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) writeFileSync(destination, golden());
