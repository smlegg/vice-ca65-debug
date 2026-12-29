# vice-ca65-debug README

This extension enables source level debugging when using the CA65 assembler and linker with the VICE emulator.

## Features

- Source level debugging
- Breakpoints, conditional breakpoints, read/write breakpoints and logpoints
- Inspect and modify registers in the variables panel
- Inspect symbols defined in the source code in the watch window (and use them in expressions)
- Read and write memory.  Recommended extension for memory views: Memory inspector (eclipse-cdt.memory-inspector)
- Hover symbols in the source code
- Disassembly view
- CPU history view
- JAM instruction treated as an exception

## Getting started

### Prerequisites

1. VICE emulator (https://vice-emu.sourceforge.io/)
2. CC65 toolchain (https://www.cc65.org/)

### VICE

The path to the VICE emulator (usually x64sc.exe for Windows or x64sc for Linux) must be specified in the settings for this extension: [vice-ca65-debug.viceBinary](vscode://settings/vice-ca65-debug.viceBinary)

### CA65/LD65

When assembling with CA65 use the -g option to produce debug info.  When linking with LD65 use the --dbgfile option to output a debug info file.

### Launch configuration

Example launch configuration:

```
{
	"version": "0.2.0",
	"configurations": [
		{
			"type": "vice-ca65",
			"request": "launch",
			"name": "Launch my C64 program",
			"program": "${workspaceFolder}/Disks/mydisk.d64",
			"debugInfo": "${workspaceFolder}/Obj/myprogram.dbg"
		}
	]
}
```

- program may be any .d64 or .prg - this is passed directly to VICE to launch the program
- debugInfo must point to the .dbg file produced by your LD65 link step
- Other standard configuration options such as preLaunchTask may be used as normal

### Watch expressions

Given the following code:

```ca65
	.zeropage

Ptr: .word 0

	.code

Main:
	lda #10
	sta MyByte
	lda #<MyData
	sta Ptr
	lda #>MyData
	sta Ptr + 1
	ldx #3
	rts

	.data

MyByte: .byte 0
MyWord: .word $1234
MyData: .byte 1,2,3,4,5
```

With a breakpoint on the rts here are some example watch expressions:

![](media/watch_example.png)

Note that in this example *Ptr dereferences Ptr and shows the address that it stores (since it is a .word).  Adding ",5" to the end shows 5 bytes starting at the address that Ptr points to.  **Ptr dereferences twice and shows the byte that the zero page pointer is pointing to.

Expressions are also supported:

![](media/watch_example_2.png)

Right clicking on any watch expression will allow you to set a memory breakpoint (for example, right clicking on element 2 of MyData will allow you to set a breakpoint when that byte changes).

### Conditional breakpoints

Conditional breakpoint expressions are passed directly to VICE and only support the limited expression parsing that the VICE monitor supports.  Some working examples:

```
A == $00
X < $07
```
