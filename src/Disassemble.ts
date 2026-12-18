import * as vscode from 'vscode';
import { DebugProtocol } from '@vscode/debugprotocol';
import { ViceMonitor } from './ViceMonitor.js';
import { DebugInfo } from './DebugInfo.js';
import { start } from 'repl';
import { bool } from '@lickle/bin';

enum AddressingMode
{
	Implied,
	Immediate,
	Absolute,
	ZeroPage,
	AbsoluteX,
	AbsoluteY,
	ZeroPageX,
	ZeroPageY,
	Indirect,
	IndirectX,
	IndirectY,
	Relative
};

interface Opcode
{
	name: string
	addressingMode: AddressingMode
};

const LARGEST_INSTRUCTION_SIZE = 3;

const OPERAND_SIZE: number[] =
[
	/* Implied */ 	0,
	/* Immediate */	1,
	/* Absolute */	2,
	/* ZeroPage */	1,
	/* AbsoluteX */	2,
	/* AbsoluteY */	2,
	/* ZeroPageX */	1,
	/* ZeroPageY */	1,
	/* Indirect */	2,
	/* IndirectX */	1,
	/* IndirectY */	1,
	/* Relative */	1
];

const OPCODES: Opcode[] =
[
	/* 00 */ { name: "brk", addressingMode: AddressingMode.Implied },
	/* 01 */ { name: "ora", addressingMode: AddressingMode.IndirectX },
	/* 02 */ { name: "jam", addressingMode: AddressingMode.Implied },
	/* 03 */ { name: "slo", addressingMode: AddressingMode.IndirectX },
	/* 04 */ { name: "nop", addressingMode: AddressingMode.ZeroPage },
	/* 05 */ { name: "ora", addressingMode: AddressingMode.ZeroPage },
	/* 06 */ { name: "asl", addressingMode: AddressingMode.ZeroPage },
	/* 07 */ { name: "slo", addressingMode: AddressingMode.ZeroPage },
	/* 08 */ { name: "php", addressingMode: AddressingMode.Implied },
	/* 09 */ { name: "ora", addressingMode: AddressingMode.Immediate },
	/* 0a */ { name: "asl", addressingMode: AddressingMode.Implied },
	/* 0b */ { name: "anc", addressingMode: AddressingMode.Immediate },
	/* 0c */ { name: "nop", addressingMode: AddressingMode.Absolute },
	/* 0d */ { name: "ora", addressingMode: AddressingMode.Absolute },
	/* 0e */ { name: "asl", addressingMode: AddressingMode.Absolute },
	/* 0f */ { name: "slo", addressingMode: AddressingMode.Absolute },

	/* 10 */ { name: "bpl", addressingMode: AddressingMode.Relative },
	/* 11 */ { name: "ora", addressingMode: AddressingMode.IndirectY },
	/* 12 */ { name: "jam", addressingMode: AddressingMode.Implied },
	/* 13 */ { name: "slo", addressingMode: AddressingMode.IndirectY },
	/* 14 */ { name: "nop", addressingMode: AddressingMode.ZeroPageX },
	/* 15 */ { name: "ora", addressingMode: AddressingMode.ZeroPageX },
	/* 16 */ { name: "asl", addressingMode: AddressingMode.ZeroPageX },
	/* 17 */ { name: "slo", addressingMode: AddressingMode.ZeroPageX },
	/* 18 */ { name: "clc", addressingMode: AddressingMode.Implied },
	/* 19 */ { name: "ora", addressingMode: AddressingMode.AbsoluteY },
	/* 1a */ { name: "nop", addressingMode: AddressingMode.Implied },
	/* 1b */ { name: "slo", addressingMode: AddressingMode.AbsoluteY },
	/* 1c */ { name: "nop", addressingMode: AddressingMode.AbsoluteX },
	/* 1d */ { name: "ora", addressingMode: AddressingMode.AbsoluteX },
	/* 1e */ { name: "asl", addressingMode: AddressingMode.AbsoluteX },
	/* 1f */ { name: "slo", addressingMode: AddressingMode.AbsoluteX },

	/* 20 */ { name: "jsr", addressingMode: AddressingMode.Absolute },
	/* 21 */ { name: "and", addressingMode: AddressingMode.IndirectX },
	/* 22 */ { name: "jam", addressingMode: AddressingMode.Implied },
	/* 23 */ { name: "rla", addressingMode: AddressingMode.IndirectX },
	/* 24 */ { name: "bit", addressingMode: AddressingMode.ZeroPage },
	/* 25 */ { name: "and", addressingMode: AddressingMode.ZeroPage },
	/* 26 */ { name: "rol", addressingMode: AddressingMode.ZeroPage },
	/* 27 */ { name: "rla", addressingMode: AddressingMode.ZeroPage },
	/* 28 */ { name: "plp", addressingMode: AddressingMode.Implied },
	/* 29 */ { name: "and", addressingMode: AddressingMode.Immediate },
	/* 2a */ { name: "rol", addressingMode: AddressingMode.Implied },
	/* 2b */ { name: "anc", addressingMode: AddressingMode.Immediate },
	/* 2c */ { name: "bit", addressingMode: AddressingMode.Absolute },
	/* 2d */ { name: "and", addressingMode: AddressingMode.Absolute },
	/* 2e */ { name: "rol", addressingMode: AddressingMode.Absolute },
	/* 2f */ { name: "rla", addressingMode: AddressingMode.Absolute },

	/* 30 */ { name: "bmi", addressingMode: AddressingMode.Relative },
	/* 31 */ { name: "and", addressingMode: AddressingMode.IndirectY },
	/* 32 */ { name: "jam", addressingMode: AddressingMode.Implied },
	/* 33 */ { name: "rla", addressingMode: AddressingMode.IndirectY },
	/* 34 */ { name: "nop", addressingMode: AddressingMode.ZeroPageX },
	/* 35 */ { name: "and", addressingMode: AddressingMode.ZeroPageX },
	/* 36 */ { name: "rol", addressingMode: AddressingMode.ZeroPageX },
	/* 37 */ { name: "rla", addressingMode: AddressingMode.ZeroPageX },
	/* 38 */ { name: "sec", addressingMode: AddressingMode.Implied },
	/* 39 */ { name: "and", addressingMode: AddressingMode.AbsoluteY },
	/* 3a */ { name: "nop", addressingMode: AddressingMode.Implied },
	/* 3b */ { name: "rla", addressingMode: AddressingMode.AbsoluteY },
	/* 3c */ { name: "nop", addressingMode: AddressingMode.AbsoluteX },
	/* 3d */ { name: "and", addressingMode: AddressingMode.AbsoluteX },
	/* 3e */ { name: "rol", addressingMode: AddressingMode.AbsoluteX },
	/* 3f */ { name: "rla", addressingMode: AddressingMode.AbsoluteX },

	/* 40 */ { name: "rti", addressingMode: AddressingMode.Implied },
	/* 41 */ { name: "eor", addressingMode: AddressingMode.IndirectX },
	/* 42 */ { name: "jam", addressingMode: AddressingMode.Implied },
	/* 43 */ { name: "sre", addressingMode: AddressingMode.IndirectX },
	/* 44 */ { name: "nop", addressingMode: AddressingMode.ZeroPage },
	/* 45 */ { name: "eor", addressingMode: AddressingMode.ZeroPage },
	/* 46 */ { name: "lsr", addressingMode: AddressingMode.ZeroPage },
	/* 47 */ { name: "sre", addressingMode: AddressingMode.ZeroPage },
	/* 48 */ { name: "pha", addressingMode: AddressingMode.Implied },
	/* 49 */ { name: "eor", addressingMode: AddressingMode.Immediate },
	/* 4a */ { name: "lsr", addressingMode: AddressingMode.Implied },
	/* 4b */ { name: "alr", addressingMode: AddressingMode.Immediate },
	/* 4c */ { name: "jmp", addressingMode: AddressingMode.Absolute },
	/* 4d */ { name: "eor", addressingMode: AddressingMode.Absolute },
	/* 4e */ { name: "lsr", addressingMode: AddressingMode.Absolute },
	/* 4f */ { name: "sre", addressingMode: AddressingMode.Absolute },

	/* 50 */ { name: "bvc", addressingMode: AddressingMode.Relative },
	/* 51 */ { name: "eor", addressingMode: AddressingMode.IndirectY },
	/* 52 */ { name: "jam", addressingMode: AddressingMode.Implied },
	/* 53 */ { name: "sre", addressingMode: AddressingMode.IndirectY },
	/* 54 */ { name: "nop", addressingMode: AddressingMode.ZeroPageX },
	/* 55 */ { name: "eor", addressingMode: AddressingMode.ZeroPageX },
	/* 56 */ { name: "lsr", addressingMode: AddressingMode.ZeroPageX },
	/* 57 */ { name: "sre", addressingMode: AddressingMode.ZeroPageX },
	/* 58 */ { name: "cli", addressingMode: AddressingMode.Implied },
	/* 59 */ { name: "eor", addressingMode: AddressingMode.AbsoluteY },
	/* 5a */ { name: "nop", addressingMode: AddressingMode.Implied },
	/* 5b */ { name: "sre", addressingMode: AddressingMode.AbsoluteY },
	/* 5c */ { name: "nop", addressingMode: AddressingMode.AbsoluteX },
	/* 5d */ { name: "eor", addressingMode: AddressingMode.AbsoluteX },
	/* 5e */ { name: "lsr", addressingMode: AddressingMode.AbsoluteX },
	/* 5f */ { name: "sre", addressingMode: AddressingMode.AbsoluteX },

	/* 60 */ { name: "rts", addressingMode: AddressingMode.Implied },
	/* 61 */ { name: "adc", addressingMode: AddressingMode.IndirectX },
	/* 62 */ { name: "jam", addressingMode: AddressingMode.Implied },
	/* 63 */ { name: "rra", addressingMode: AddressingMode.IndirectX },
	/* 64 */ { name: "nop", addressingMode: AddressingMode.ZeroPage },
	/* 65 */ { name: "adc", addressingMode: AddressingMode.ZeroPage },
	/* 66 */ { name: "ror", addressingMode: AddressingMode.ZeroPage },
	/* 67 */ { name: "rra", addressingMode: AddressingMode.ZeroPage },
	/* 68 */ { name: "pla", addressingMode: AddressingMode.Implied },
	/* 69 */ { name: "adc", addressingMode: AddressingMode.Immediate },
	/* 6a */ { name: "ror", addressingMode: AddressingMode.Implied },
	/* 6b */ { name: "arr", addressingMode: AddressingMode.Immediate },
	/* 6c */ { name: "jmp", addressingMode: AddressingMode.Indirect },
	/* 6d */ { name: "adc", addressingMode: AddressingMode.Absolute },
	/* 6e */ { name: "ror", addressingMode: AddressingMode.Absolute },
	/* 6f */ { name: "rra", addressingMode: AddressingMode.Absolute },

	/* 70 */ { name: "bvs", addressingMode: AddressingMode.Relative },
	/* 71 */ { name: "adc", addressingMode: AddressingMode.IndirectY },
	/* 72 */ { name: "jam", addressingMode: AddressingMode.Implied },
	/* 73 */ { name: "rra", addressingMode: AddressingMode.IndirectY },
	/* 74 */ { name: "nop", addressingMode: AddressingMode.ZeroPageX },
	/* 75 */ { name: "adc", addressingMode: AddressingMode.ZeroPageX },
	/* 76 */ { name: "ror", addressingMode: AddressingMode.ZeroPageX },
	/* 77 */ { name: "rra", addressingMode: AddressingMode.ZeroPageX },
	/* 78 */ { name: "sei", addressingMode: AddressingMode.Implied },
	/* 79 */ { name: "adc", addressingMode: AddressingMode.AbsoluteY },
	/* 7a */ { name: "nop", addressingMode: AddressingMode.Implied },
	/* 7b */ { name: "rra", addressingMode: AddressingMode.AbsoluteY },
	/* 7c */ { name: "nop", addressingMode: AddressingMode.AbsoluteX },
	/* 7d */ { name: "adc", addressingMode: AddressingMode.AbsoluteX },
	/* 7e */ { name: "ror", addressingMode: AddressingMode.AbsoluteX },
	/* 7f */ { name: "rra", addressingMode: AddressingMode.AbsoluteX },

	/* 80 */ { name: "nop", addressingMode: AddressingMode.Immediate },
	/* 81 */ { name: "sta", addressingMode: AddressingMode.IndirectX },
	/* 82 */ { name: "nop", addressingMode: AddressingMode.Immediate },
	/* 83 */ { name: "sax", addressingMode: AddressingMode.IndirectX },
	/* 84 */ { name: "sty", addressingMode: AddressingMode.ZeroPage },
	/* 85 */ { name: "sta", addressingMode: AddressingMode.ZeroPage },
	/* 86 */ { name: "stx", addressingMode: AddressingMode.ZeroPage },
	/* 87 */ { name: "sax", addressingMode: AddressingMode.ZeroPage },
	/* 88 */ { name: "dey", addressingMode: AddressingMode.Implied },
	/* 89 */ { name: "nop", addressingMode: AddressingMode.Immediate },
	/* 8a */ { name: "txa", addressingMode: AddressingMode.Implied },
	/* 8b */ { name: "ane", addressingMode: AddressingMode.Immediate },
	/* 8c */ { name: "sty", addressingMode: AddressingMode.Absolute },
	/* 8d */ { name: "sta", addressingMode: AddressingMode.Absolute },
	/* 8e */ { name: "stx", addressingMode: AddressingMode.Absolute },
	/* 8f */ { name: "sax", addressingMode: AddressingMode.Absolute },

	/* 90 */ { name: "bcc", addressingMode: AddressingMode.Relative },
	/* 91 */ { name: "sta", addressingMode: AddressingMode.IndirectY },
	/* 92 */ { name: "jam", addressingMode: AddressingMode.Implied },
	/* 93 */ { name: "sha", addressingMode: AddressingMode.IndirectY },
	/* 94 */ { name: "sty", addressingMode: AddressingMode.ZeroPageX },
	/* 95 */ { name: "sta", addressingMode: AddressingMode.ZeroPageX },
	/* 96 */ { name: "stx", addressingMode: AddressingMode.ZeroPageY },
	/* 97 */ { name: "sax", addressingMode: AddressingMode.ZeroPageY },
	/* 98 */ { name: "tya", addressingMode: AddressingMode.Implied },
	/* 99 */ { name: "sta", addressingMode: AddressingMode.AbsoluteY },
	/* 9a */ { name: "txs", addressingMode: AddressingMode.Implied },
	/* 9b */ { name: "tas", addressingMode: AddressingMode.AbsoluteY },
	/* 9c */ { name: "shy", addressingMode: AddressingMode.AbsoluteX },
	/* 9d */ { name: "sta", addressingMode: AddressingMode.AbsoluteX },
	/* 9e */ { name: "shx", addressingMode: AddressingMode.AbsoluteY },
	/* 9f */ { name: "sha", addressingMode: AddressingMode.AbsoluteY },

	/* a0 */ { name: "ldy", addressingMode: AddressingMode.Immediate },
	/* a1 */ { name: "lda", addressingMode: AddressingMode.IndirectX },
	/* a2 */ { name: "ldx", addressingMode: AddressingMode.Immediate },
	/* a3 */ { name: "lax", addressingMode: AddressingMode.IndirectX },
	/* a4 */ { name: "ldy", addressingMode: AddressingMode.ZeroPage },
	/* a5 */ { name: "lda", addressingMode: AddressingMode.ZeroPage },
	/* a6 */ { name: "ldx", addressingMode: AddressingMode.ZeroPage },
	/* a7 */ { name: "lax", addressingMode: AddressingMode.ZeroPage },
	/* a8 */ { name: "tay", addressingMode: AddressingMode.Implied },
	/* a9 */ { name: "lda", addressingMode: AddressingMode.Immediate },
	/* aa */ { name: "tax", addressingMode: AddressingMode.Implied },
	/* ab */ { name: "lxa", addressingMode: AddressingMode.Immediate },
	/* ac */ { name: "ldy", addressingMode: AddressingMode.Absolute },
	/* ad */ { name: "lda", addressingMode: AddressingMode.Absolute },
	/* ae */ { name: "ldx", addressingMode: AddressingMode.Absolute },
	/* af */ { name: "lax", addressingMode: AddressingMode.Absolute },

	/* b0 */ { name: "bcs", addressingMode: AddressingMode.Relative },
	/* b1 */ { name: "lda", addressingMode: AddressingMode.IndirectY },
	/* b2 */ { name: "jam", addressingMode: AddressingMode.Implied },
	/* b3 */ { name: "lax", addressingMode: AddressingMode.IndirectY },
	/* b4 */ { name: "ldy", addressingMode: AddressingMode.ZeroPageX },
	/* b5 */ { name: "lda", addressingMode: AddressingMode.ZeroPageX },
	/* b6 */ { name: "ldx", addressingMode: AddressingMode.ZeroPageY },
	/* b7 */ { name: "lax", addressingMode: AddressingMode.ZeroPageY },
	/* b8 */ { name: "clv", addressingMode: AddressingMode.Implied },
	/* b9 */ { name: "lda", addressingMode: AddressingMode.AbsoluteY },
	/* ba */ { name: "tsx", addressingMode: AddressingMode.Implied },
	/* bb */ { name: "las", addressingMode: AddressingMode.AbsoluteY },
	/* bc */ { name: "ldy", addressingMode: AddressingMode.AbsoluteX },
	/* bd */ { name: "lda", addressingMode: AddressingMode.AbsoluteX },
	/* be */ { name: "ldx", addressingMode: AddressingMode.AbsoluteY },
	/* bf */ { name: "lax", addressingMode: AddressingMode.AbsoluteY },

	/* c0 */ { name: "cpy", addressingMode: AddressingMode.Immediate },
	/* c1 */ { name: "cmp", addressingMode: AddressingMode.IndirectX },
	/* c2 */ { name: "nop", addressingMode: AddressingMode.Immediate },
	/* c3 */ { name: "dcp", addressingMode: AddressingMode.IndirectX },
	/* c4 */ { name: "cpy", addressingMode: AddressingMode.ZeroPage },
	/* c5 */ { name: "cmp", addressingMode: AddressingMode.ZeroPage },
	/* c6 */ { name: "dec", addressingMode: AddressingMode.ZeroPage },
	/* c7 */ { name: "dcp", addressingMode: AddressingMode.ZeroPage },
	/* c8 */ { name: "iny", addressingMode: AddressingMode.Implied },
	/* c9 */ { name: "cmp", addressingMode: AddressingMode.Immediate },
	/* ca */ { name: "dex", addressingMode: AddressingMode.Implied },
	/* cb */ { name: "sbx", addressingMode: AddressingMode.Immediate },
	/* cc */ { name: "cpy", addressingMode: AddressingMode.Absolute },
	/* cd */ { name: "cmp", addressingMode: AddressingMode.Absolute },
	/* ce */ { name: "dec", addressingMode: AddressingMode.Absolute },
	/* cf */ { name: "dcp", addressingMode: AddressingMode.Absolute },

	/* d0 */ { name: "bne", addressingMode: AddressingMode.Relative },
	/* d1 */ { name: "cmp", addressingMode: AddressingMode.IndirectY },
	/* d2 */ { name: "jam", addressingMode: AddressingMode.Implied },
	/* d3 */ { name: "dcp", addressingMode: AddressingMode.IndirectY },
	/* d4 */ { name: "nop", addressingMode: AddressingMode.ZeroPageX },
	/* d5 */ { name: "cmp", addressingMode: AddressingMode.ZeroPageX },
	/* d6 */ { name: "dec", addressingMode: AddressingMode.ZeroPageX },
	/* d7 */ { name: "dcp", addressingMode: AddressingMode.ZeroPageX },
	/* d8 */ { name: "cld", addressingMode: AddressingMode.Implied },
	/* d9 */ { name: "cmp", addressingMode: AddressingMode.AbsoluteY },
	/* da */ { name: "nop", addressingMode: AddressingMode.Implied },
	/* db */ { name: "dcp", addressingMode: AddressingMode.AbsoluteY },
	/* dc */ { name: "nop", addressingMode: AddressingMode.AbsoluteX },
	/* dd */ { name: "cmp", addressingMode: AddressingMode.AbsoluteX },
	/* de */ { name: "dec", addressingMode: AddressingMode.AbsoluteY },
	/* df */ { name: "dcp", addressingMode: AddressingMode.AbsoluteY },

	/* e0 */ { name: "cpx", addressingMode: AddressingMode.Immediate },
	/* e1 */ { name: "sbc", addressingMode: AddressingMode.IndirectX },
	/* e2 */ { name: "nop", addressingMode: AddressingMode.Immediate },
	/* e3 */ { name: "isc", addressingMode: AddressingMode.IndirectX },
	/* e4 */ { name: "cpx", addressingMode: AddressingMode.ZeroPage },
	/* e5 */ { name: "sbc", addressingMode: AddressingMode.ZeroPage },
	/* e6 */ { name: "inc", addressingMode: AddressingMode.ZeroPage },
	/* e7 */ { name: "isc", addressingMode: AddressingMode.ZeroPage },
	/* e8 */ { name: "inx", addressingMode: AddressingMode.Implied },
	/* e9 */ { name: "sbc", addressingMode: AddressingMode.Immediate },
	/* ea */ { name: "nop", addressingMode: AddressingMode.Implied },
	/* eb */ { name: "usbc", addressingMode: AddressingMode.Immediate },
	/* ec */ { name: "cpx", addressingMode: AddressingMode.Absolute },
	/* ed */ { name: "sbc", addressingMode: AddressingMode.Absolute },
	/* ee */ { name: "inc", addressingMode: AddressingMode.Absolute },
	/* ef */ { name: "isc", addressingMode: AddressingMode.Absolute },

	/* f0 */ { name: "beq", addressingMode: AddressingMode.Relative },
	/* f1 */ { name: "sbc", addressingMode: AddressingMode.IndirectY },
	/* f2 */ { name: "jam", addressingMode: AddressingMode.Implied },
	/* f3 */ { name: "isc", addressingMode: AddressingMode.IndirectY },
	/* f4 */ { name: "nop", addressingMode: AddressingMode.ZeroPageX },
	/* f5 */ { name: "sbc", addressingMode: AddressingMode.ZeroPageX },
	/* f6 */ { name: "inc", addressingMode: AddressingMode.ZeroPageX },
	/* f7 */ { name: "isc", addressingMode: AddressingMode.ZeroPageX },
	/* f8 */ { name: "sed", addressingMode: AddressingMode.Implied },
	/* f9 */ { name: "sbc", addressingMode: AddressingMode.AbsoluteY },
	/* fa */ { name: "nop", addressingMode: AddressingMode.Implied },
	/* fb */ { name: "isc", addressingMode: AddressingMode.AbsoluteY },
	/* fc */ { name: "nop", addressingMode: AddressingMode.AbsoluteX },
	/* fd */ { name: "sbc", addressingMode: AddressingMode.AbsoluteX },
	/* fe */ { name: "inc", addressingMode: AddressingMode.AbsoluteX },
	/* ff */ { name: "isc", addressingMode: AddressingMode.AbsoluteX },
];

function addressToString(address: number, bits: number, debugInfo: DebugInfo | null): string
{
	const symbol = debugInfo?.symbolFromAddress(address);
	if (symbol)
	{
		return symbol;
	} else
	{
		return `$${address.toString(16).padStart(Math.floor(bits / 8), '0')}`;
	}
}

function nextInstruction(offset: number, data: number[]): number | undefined
{
	if (offset >= data.length)
	{
		return undefined;
	}

	const op = data[offset];
	const opcode = OPCODES[op];
	const nextOffset = offset + 1 + OPERAND_SIZE[opcode.addressingMode];

	if (nextOffset >= data.length)
	{
		return undefined;
	}

	const nextOp = data[nextOffset];
	const nextOpcode = OPCODES[nextOp];
	const nextNextOffset = nextOffset + 1 + OPERAND_SIZE[nextOpcode.addressingMode];

	return (nextNextOffset <= data.length) ? nextOffset : undefined;
}

function seekForward(startOffset: number, count: number, data: number[]): [offset: number, count: number]
{
	var currentOffset = startOffset;
	for (var i = 0; i < count; i++)
	{
		var nextOffset = nextInstruction(currentOffset, data);
		if (!nextOffset)
		{
			return [currentOffset, i];
		}
		currentOffset = nextOffset;
	}
	return [currentOffset, count];
}

function seekBackward(startOffset: number, offsetToAddress: number, count: number, anchorLabelIndex: number | undefined, debugInfo: DebugInfo | null, data: number[]): [offset: number, count: number, nextLabel: number | undefined]
{
	const minSearchOffset = Math.max(0, startOffset - ((count + 1) * LARGEST_INSTRUCTION_SIZE));
	const anchorLabelAddress = (anchorLabelIndex !== undefined) ? debugInfo?.labelAddressByIndex(anchorLabelIndex) : undefined;
	const anchorLabelOffset = (anchorLabelAddress !== undefined) ? anchorLabelAddress - offsetToAddress : undefined;

	var instructionStart: [offset: number, nextLabel: number | undefined][] = [];

	var searchOffset = ((anchorLabelOffset !== undefined) && (anchorLabelOffset < minSearchOffset)) ? anchorLabelOffset : minSearchOffset;
	var nextLabelIndex = anchorLabelIndex ? debugInfo?.nextLabelIndex(anchorLabelIndex) : undefined;
	var nextLabelOffset = nextLabelIndex ? ((debugInfo?.labelAddressByIndex(nextLabelIndex) ?? 0) - offsetToAddress)  : undefined;

	while (searchOffset < startOffset)
	{
		const op = data[searchOffset];
		const opcode = OPCODES[op];
		const instructionSize = 1 + OPERAND_SIZE[opcode.addressingMode];
		const nextOffset = searchOffset + instructionSize;
		const beforeStart = searchOffset <= startOffset;
		const nextRealignmentOffset = beforeStart ? ((nextLabelOffset !== undefined) ? Math.min(nextLabelOffset, startOffset) : startOffset) : nextLabelOffset;

		if ((searchOffset !== nextRealignmentOffset) && (nextRealignmentOffset !== undefined) && (nextOffset > nextRealignmentOffset))
		{
			instructionStart.push([ searchOffset, nextLabelIndex ]);
			searchOffset++;
		} else
		{
			while ((nextLabelIndex !== undefined) && (searchOffset === nextLabelOffset))
			{
				nextLabelIndex = debugInfo?.nextLabelIndex(nextLabelIndex);
				nextLabelOffset = (nextLabelIndex !== undefined) ? ((debugInfo?.labelAddressByIndex(nextLabelIndex) ?? 0) - offsetToAddress) : undefined;
			}

			instructionStart.push([ searchOffset, nextLabelIndex ]);
			searchOffset += instructionSize;
		}
	}

	const resultCount = Math.min(instructionStart.length, count);
	const resultInstructionStart = instructionStart[instructionStart.length - resultCount];
	return [resultInstructionStart[0], resultCount, resultInstructionStart[1]];
}

export async function disassemble(address: number, count: number, instructionOffset: number, monitor: ViceMonitor, debugInfo: DebugInfo | null, resolveSymbols: boolean): Promise<DebugProtocol.DisassembledInstruction[]>
{
	const initialStartAddress = Math.max(0, (instructionOffset < 0) ? (address + ((instructionOffset - 1) * LARGEST_INSTRUCTION_SIZE)) : address);
	const anchorLabelIndex = (instructionOffset < 0) ? debugInfo?.closestLabelIndex(initialStartAddress) : undefined;
	const anchorLabelAddress = (anchorLabelIndex !== undefined) ? debugInfo?.labelAddressByIndex(anchorLabelIndex) : undefined;
	const anchorLabelName = (anchorLabelIndex !== undefined) ? debugInfo?.labelNameByIndex(anchorLabelIndex) : undefined;

	const readStartAddress = anchorLabelAddress ?? initialStartAddress;
	const readEndAddress = Math.min(0x10000, Math.max(address + LARGEST_INSTRUCTION_SIZE, readStartAddress + (count * LARGEST_INSTRUCTION_SIZE)));
	const sizeToRead = readEndAddress - readStartAddress;
	const data = await monitor.readMemory(readStartAddress, sizeToRead);

	var offset = address - readStartAddress;

	var nextLabelIndex: number | undefined = undefined;
	if (instructionOffset > 0)
	{
		const [seekOffset, offsetCount] = seekForward(offset, instructionOffset, data);
		if (offsetCount < instructionOffset)
		{
			return [];
		}

		offset = seekOffset;
	} else if (instructionOffset < 0)
	{
		const [seekOffset, offsetCount, seekLabelIndex] = seekBackward(offset, readStartAddress, -instructionOffset, anchorLabelIndex, debugInfo, data);
		if (offsetCount < -instructionOffset)
		{
			return [];
		}

		offset = seekOffset;
		nextLabelIndex = seekLabelIndex;
	}

	var nextLabelOffset = (nextLabelIndex !== undefined) ? ((debugInfo?.labelAddressByIndex(nextLabelIndex) ?? 0) - readStartAddress) : undefined;
	var addressOffset = address - readStartAddress;

	var disassembled: DebugProtocol.DisassembledInstruction[] = [];
	for (var i = 0; i < count; i++)
	{
		const op = data[offset];
		const opcode = OPCODES[op];
		const instructionSize = 1 + OPERAND_SIZE[opcode.addressingMode];
		const nextOffset = offset + instructionSize;
		const beforeAddress = offset <= addressOffset;
		const nextRealignmentOffset = beforeAddress ? ((nextLabelOffset !== undefined) ? Math.min(nextLabelOffset, addressOffset) : addressOffset) : nextLabelOffset;

		if (nextOffset > data.length)
		{
			break;
		}

		if ((offset !== nextRealignmentOffset) && (nextRealignmentOffset !== undefined) && (nextOffset > nextRealignmentOffset))
		{
			disassembled.push({
				address: `0x${(readStartAddress + offset).toString(16)}`,
				instructionBytes: Buffer.from(data.slice(offset, offset + 1)).toString("hex"),
				instruction: "???",
				presentationHint: "invalid"
			});
			offset++;
		} else
		{
			var operand: string | undefined = undefined;

			switch (opcode.addressingMode)
			{
				case AddressingMode.Implied:
					break;

				case AddressingMode.Immediate:
					operand = `#$${data[offset + 1].toString(16).padStart(2, '0')}`;
					break;

				case AddressingMode.Absolute:
				{
					const operandAddress = data[offset + 1] | (data[offset + 2] << 8);
					operand = addressToString(operandAddress, 16, debugInfo);
					break;
				}

				case AddressingMode.ZeroPage:
				{
					const operandAddress = data[offset + 1];
					operand = addressToString(operandAddress, 8, debugInfo);
					break;
				}

				case AddressingMode.AbsoluteX:
				{
					const operandAddress = data[offset + 1] | (data[offset + 2] << 8);
					operand = `${addressToString(operandAddress, 16, debugInfo)},x`;
					break;
				}

				case AddressingMode.AbsoluteY:
				{
					const operandAddress = data[offset + 1] | (data[offset + 2] << 8);
					operand = `${addressToString(operandAddress, 16, debugInfo)},y`;
					break;
				}

				case AddressingMode.ZeroPageX:
				{
					const operandAddress = data[offset + 1];
					operand = `${addressToString(operandAddress, 8, debugInfo)},x`;
					break;
				}

				case AddressingMode.ZeroPageY:
				{
					const operandAddress = data[offset + 1];
					operand = `${addressToString(operandAddress, 8, debugInfo)},y`;
					break;
				}

				case AddressingMode.Indirect:
				{
					const operandAddress = data[offset + 1] | (data[offset + 2] << 8);
					operand = `(${addressToString(operandAddress, 16, debugInfo)})`;
					break;
				}

				case AddressingMode.IndirectX:
				{
					const operandAddress = data[offset + 1];
					operand = `(${addressToString(operandAddress, 8, debugInfo)},x)`;
					break;
				}

				case AddressingMode.IndirectY:
				{
					const operandAddress = data[offset + 1];
					operand = `(${addressToString(operandAddress, 8, debugInfo)}),y`;
					break;
				}

				case AddressingMode.Relative:
				{
					const operandAddress = readStartAddress + offset + ((data[offset + 1] << 24) >> 24);
					operand = `$${operandAddress.toString(16).padStart(4, '0')}`;
					break;
				}
			}

			disassembled.push({
				address: `0x${(readStartAddress + offset).toString(16)}`,
				instructionBytes: Buffer.from(data.slice(offset, offset + 1 + OPERAND_SIZE[opcode.addressingMode])).toString("hex"),
				instruction: operand ? `${opcode.name} ${operand}` : opcode.name,
				symbol: (resolveSymbols && (nextLabelIndex !== undefined) && (offset === nextLabelOffset)) ? debugInfo?.labelNameByIndex(nextLabelIndex) : undefined,
				presentationHint: "normal"
			});

			while ((nextLabelIndex !== undefined) && (offset === nextLabelOffset))
			{
				nextLabelIndex = debugInfo?.nextLabelIndex(nextLabelIndex);
				nextLabelOffset = (nextLabelIndex !== undefined) ? ((debugInfo?.labelAddressByIndex(nextLabelIndex) ?? 0) - readStartAddress) : undefined;
			}

			offset = nextOffset;
		}
	}

	return disassembled;
}
