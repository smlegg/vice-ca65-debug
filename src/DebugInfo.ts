import * as fs from 'fs';
import { lowerBound } from '@algorithm.ts/binary-search';
import * as vscode from 'vscode';
import * as path from 'path';

export interface DebugInfoLine
{
	file: number;
	line: number;
	spans: number[];
};

export interface DebugInfoModule
{
	name: string;
	file: number;
};

export interface DebugInfoSegment
{
	name: string;
	start: number;
	size: number;
};

export interface DebugInfoSpan
{
	segment: number;
	start: number;
	size: number;
};

export interface DebugInfoScope
{
	name: string;
	module: number;
	size: number | undefined;
	spans: number[];
	parent: number | undefined;
};

export type AddressSize = 'absolute' | 'zeropage';
export type SymbolType = 'lab' | 'equ' | 'imp';

export interface DebugInfoSymbol
{
	name: string;
	addrSize: AddressSize;
	size: number | undefined;
	scope: number | undefined;
	def: number | undefined;
	ref: number[];
	value: number | undefined;
	segment: number;
	type: SymbolType;
};

export interface SourceLocation
{
	fileName: string
	line: number
};

export interface AbsoluteSpan
{
	start: number;
	span: number;
};

export interface DebugValue
{
	value: number;
	size?: number;
	type: 'address' | 'literal';
}

export class DebugInfo
{
	private files: string[] = [];
	private lines: DebugInfoLine[] = [];
	private modules: DebugInfoModule[] = [];
	private segments: DebugInfoSegment[] = [];
	private spans: DebugInfoSpan[] = [];
	private scopes: DebugInfoScope[] = [];
	private symbols: DebugInfoSymbol[] = [];
	private orderedSpans: AbsoluteSpan[] = [];
	private linesBySpan: {[span: number]: number[]} = {};
	private fileLines: number[][] = [];
	private labelsByName: {[name: string]: DebugInfoSymbol} = {};
	private equatesByName: {[name: string]: DebugInfoSymbol} = {};
	private orderedLabels: DebugInfoSymbol[] = [];
	private orderedEquates: DebugInfoSymbol[] = [];

	public constructor(fileName: string)
	{
		const [workspaceFolder] = vscode.workspace.workspaceFolders || [];
		const rootPath = workspaceFolder?.uri.fsPath ?? "";

		const content = fs.readFileSync(fileName, 'utf-8');
		const lines = content.split(/\r?\n/);
		for (const line of lines)
		{
			const [ cmd, cmdParams ] = line.split('\t');
			let params: { [name: string]: string } = {};
			if (cmdParams)
			{
				for (const p of cmdParams.split(','))
				{
					const [ name, value ] = p.split('=');
					params[name] = value;
				}
			}
			switch (cmd)
			{
				case 'file':
					this.files[parseInt(params['id'])] = path.join(rootPath, params['name'].slice(1, -1));
					break;

				case 'line':
					this.lines[parseInt(params['id'])] = {
						file: parseInt(params['file']),
						line: parseInt(params['line']),
						spans: params['span'] ? Array.from(params['span'].split('+'), (x) => parseInt(x)) : []
					};
					break;
				case 'mod':
					this.modules[parseInt(params['id'])] = {
						name: params['name'].slice(1, -1),
						file: parseInt(params['file'])
					};
					break;
				case 'seg':
					this.segments[parseInt(params['id'])] = {
						name: params['name'].slice(1, -1),
						start: parseInt(params['start']),
						size: parseInt(params['size'])
					};
					break;
				case 'span':
					this.spans[parseInt(params['id'])] = {
						segment: parseInt(params['seg']),
						start: parseInt(params['start']),
						size: parseInt(params['size'])
					};
					break;
				case 'scope':
					this.scopes[parseInt(params['id'])] = {
						name: params['name'].slice(1, -1),
						module: parseInt(params['mod']),
						size: params['size'] ? parseInt(params['size']) : undefined,
						spans: params['span'] ? Array.from(params['span'].split('+'), (x) => parseInt(x)) : [],
						parent: params['parent'] ? parseInt(params['parent']) : undefined
					};
					break;
				case 'sym':
					this.symbols[parseInt(params['id'])] = {
						name: params['name'].slice(1, -1),
						addrSize: params['addrsize'] as AddressSize,
						size: params['size'] ? parseInt(params['size']) : undefined,
						scope: params['scope'] ? parseInt(params['scope']) : undefined,
						def: params['def'] ? parseInt(params['def']) : undefined,
						ref: params['ref'] ? Array.from(params['ref'].split('+'), (x) => parseInt(x)) : [],
						value: params['val'] ? parseInt(params['val']) : undefined,
						segment: parseInt(params['seg']),
						type: params['type'] as SymbolType
					};
					break;
			}
		}

		for (const [index, span] of this.spans.entries())
		{
			const address = this.segments[span.segment].start + span.start;
			this.orderedSpans.push({ start: address, span: index });
		}
		this.orderedSpans.sort((a, b) => a.start - b.start);

		for (let i = 0; i < this.files.length; i++)
		{
			this.fileLines.push([]);
		}

		for (const [index, line] of this.lines.entries())
		{
			for (const span of line.spans)
			{
				if (!(span in this.linesBySpan))
				{
					this.linesBySpan[span] = [ index ];
				} else
				{
					this.linesBySpan[span].push(index);
				}
			}

			this.fileLines[line.file].push(index);
		}

		for (let fileLines of this.fileLines)
		{
			fileLines.sort((a, b) => this.lines[a].line - this.lines[b].line);
		}

		for (let sym of this.symbols)
		{
			const scope = sym.scope ? this.scopes[sym.scope] : undefined;
			const fullName = scope && scope.name.length ? `${scope.name}::${sym.name}` : sym.name;
			switch (sym.type)
			{
				case 'lab':
					this.labelsByName[fullName] = sym;
					if (sym.value !== undefined)
					{
						this.orderedLabels.push(sym);
					}
					break;

				case 'equ':
					this.equatesByName[fullName] = sym;
					if (sym.value !== undefined)
					{
						this.orderedEquates.push(sym);
					}
					break;
			}
		}

		this.orderedLabels.sort((a, b) => (a.value ?? 0) - (b.value ?? 0));
		this.orderedEquates.sort((a, b) => (a.value ?? 0) - (b.value ?? 0));
	}

	public sourceLocation(addr: number) : SourceLocation | undefined
	{
		const orderedSpanIndex = lowerBound(0, this.orderedSpans.length, x => this.orderedSpans[x].start - addr);
		if (orderedSpanIndex >= 0 && orderedSpanIndex < this.orderedSpans.length && this.orderedSpans[orderedSpanIndex].span in this.linesBySpan)
		{
			for (const lineIndex of this.linesBySpan[this.orderedSpans[orderedSpanIndex].span])
			{
				const line = this.lines[lineIndex];
				const file = this.files[line.file];
				return { fileName: file, line: line.line };
			}
		}

		return undefined;
	}

	public address(location: SourceLocation) : number | undefined
	{
		const fileIndex = this.files.findIndex((f) => f === location.fileName);
		if (fileIndex < 0)
		{
			return undefined;
		}

		const fileLineIndex = lowerBound(0, this.fileLines[fileIndex].length, x  => this.lines[this.fileLines[fileIndex][x]].line - location.line);
		if (this.lines[this.fileLines[fileIndex][fileLineIndex]].line !== location.line)
		{
			return undefined;
		}

		const line = this.lines[this.fileLines[fileIndex][fileLineIndex]];
		const spanIndex = line.spans[0];
		if (!spanIndex)
		{
			return undefined;
		}

		const span = this.spans[spanIndex];

		return this.segments[span.segment].start + span.start;
	}

	public symbol(name: string) : DebugValue | undefined
	{
		if (name in this.labelsByName)
		{
			const sym = this.labelsByName[name];
			if (sym.value)
			{
				return {
					value: sym.value,
					size: sym.size,
					type: 'address'
				};
			}
		} else if (name in this.equatesByName)
		{
			const sym = this.equatesByName[name];
			if (sym.value)
			{
				return {
					value: sym.value,
					type: 'literal'
				};
			}
		}

		return undefined;
	}

	public symbolFromAddress(addr: number): string | undefined
	{
		const orderedLabelIndex = lowerBound(0, this.orderedLabels.length, x => (this.orderedLabels[x].value ?? 0) - addr);
		if (orderedLabelIndex >= 0 && orderedLabelIndex < this.orderedLabels.length && this.orderedLabels[orderedLabelIndex].value === addr)
		{
			const label = this.orderedLabels[orderedLabelIndex];
			const scope = label.scope ? this.scopes[label.scope] : undefined;
			return scope && scope.name ? `${scope.name}::${label.name}` : label.name;
		}

		const orderedEquateIndex = lowerBound(0, this.orderedEquates.length, x => (this.orderedEquates[x].value ?? 0) - addr);
		if (orderedEquateIndex >=0 && orderedEquateIndex < this.orderedEquates.length && this.orderedEquates[orderedEquateIndex].value === addr)
		{
			const equate = this.orderedEquates[orderedEquateIndex];
			const scope = equate.scope ? this.scopes[equate.scope] : undefined;
			return scope && scope.name ? `${scope.name}::${equate.name}` : equate.name;
		}

		return undefined;
	}

	public closestLabelIndex(addr: number): number | undefined
	{
		var orderedLabelIndex = lowerBound(0, this.orderedLabels.length, x => (this.orderedLabels[x].value ?? 0) - addr);
		while (orderedLabelIndex >= 0 && ((orderedLabelIndex >= this.orderedLabels.length) || (this.orderedLabels[orderedLabelIndex].value === undefined) || ((this.orderedLabels[orderedLabelIndex].value ?? 0) > addr)))
		{
			orderedLabelIndex--;
		}

		return (orderedLabelIndex < 0) ? undefined : orderedLabelIndex;
	}

	public nextLabelIndex(index: number): number | undefined
	{
		index++;
		while ((index < this.orderedLabels.length) && (this.orderedLabels[index].value === undefined))
		{
			index++;
		}
		return (index < this.orderedLabels.length) ? index : undefined;
	}


	public labelAddressByIndex(index: number): number | undefined
	{
		return this.orderedLabels[index].value;
	}

	public labelNameByIndex(index : number): string
	{
		const label = this.orderedLabels[index];
		const scope = label.scope ? this.scopes[label.scope] : undefined;
		return (scope && scope.name) ? `${scope.name}::${label.name}` : label.name;
	}
}
