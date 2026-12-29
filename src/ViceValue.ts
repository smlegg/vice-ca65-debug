export enum ValueType
{
	Numeric,
	Flags
};

export enum ValueFormat
{
	Default,
	Mixed,
	Decimal,
	Hexadecimal,
	Binary,
	Ascii
};

export class ViceValue
{
	value: number;
	bits: number;
	type: ValueType;

	constructor(value: number, bits: number, type: ValueType = ValueType.Numeric)
	{
		this.value = value;
		this.bits = bits;
		this.type = type;
	}

	private asDecimal(): string
	{
		return `${this.value}`;
	}

	private asHexadecimal(): string
	{
		return `$${this.value.toString(16).padStart(this.bits / 4, '0')}`;
	}

	private asBinary(): string
	{
		return `%${this.value.toString(2).padStart((this.bits / 8) * 8, '0')}`;
	}

	private asAscii(): string
	{
		return `'${this.value < 0x20 ? `\\${this.value.toString(16).padStart(2, '0')}`: String.fromCharCode(this.value)}'`;
	}

	public toString(format: ValueFormat): string
	{
		switch (this.type)
		{
			case ValueType.Numeric:
				switch (format)
				{
					case ValueFormat.Default:
					case ValueFormat.Mixed:
						if (this.bits === 8)
						{
							return `${this.asHexadecimal()} (${this.asDecimal()}) ${this.asAscii()}`;
						} else
						{
							return `${this.asHexadecimal()} (${this.asDecimal()})`;
						}
						break;

					case ValueFormat.Decimal: return this.asDecimal();
					case ValueFormat.Hexadecimal: return this.asHexadecimal();
					case ValueFormat.Binary: return this.asBinary();
					case ValueFormat.Ascii: return this.asAscii();
				}

			case ValueType.Flags:
				return `${this.value & 0x80 ? 'N' : '-'}${this.value & 0x40 ? 'V' : '-'}-${this.value & 0x10 ? 'B' : '-'}${this.value & 0x08 ? 'D' : '-'}${this.value & 0x04 ? 'I' : '-'}${this.value & 0x02 ? 'Z' : '-'}${this.value & 0x01 ? 'C' : '-'}`;
		}
	}

	public toStringWithAddress(address: number, format: ValueFormat)
	{
		return `$${address.toString(16).padStart(4, '0')}: ${this.toString(format)}`;
	}

	public static fromString(text: string)
	{
		var n = 0;
		if (text.startsWith('$'))
		{
			n = parseInt(text.substring(1));
		} else
		{
			n = parseInt(text);
		}
		return new ViceValue(n, Math.max(8, (Math.round(Math.log2(n) / 8) * 8)));
	}
};

export interface NamedViceValue
{
	name: string;
	value: ViceValue;
}
