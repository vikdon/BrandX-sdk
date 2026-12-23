<?php
declare(strict_types=1);

namespace Vikdon\BrandX\Internal;

use DOMDocument;
use DOMElement;
use DOMText;
use DOMXPath;
use InvalidArgumentException;

/** Two-level XML shared by OPC metadata and static SVG marks. */
final class Xml
{
    /** @return array{array<string,string>, list<array{string,array<string,string>}>} */
    public static function read(string $xml, string $ns, string $root): array
    {
        if (strlen($xml) > 1048576 || str_contains($xml, "\0") || preg_match('//u', $xml) !== 1) {
            throw new InvalidArgumentException("Invalid UTF-8 or size in $root");
        }
        // Exclude DTDs, processing instructions, CDATA and comments before parsing.
        $xml = preg_replace('/^\xEF\xBB\xBF/', '', $xml);
        $body = preg_replace('/^<\?xml\s+version\s*=\s*(["\'])1\.0\1(?:\s+encoding\s*=\s*(["\'])UTF-8\2)?(?:\s+standalone\s*=\s*(["\'])(?:yes|no)\3)?\s*\?>/i', '', $xml);
        if (!$body || str_contains($body, '<!') || str_contains($body, '<?')
            || ($root !== 'svg' && preg_match('/\sxmlns:xml\s*=/', $body))) {
            throw new InvalidArgumentException("Unsupported XML in $root");
        }
        $doc = new DOMDocument();
        if (!@$doc->loadXML($xml, LIBXML_NONET | LIBXML_COMPACT) || !$doc->documentElement
            || $doc->documentElement->localName !== $root || $doc->doctype) {
            throw new InvalidArgumentException("Malformed $root");
        }
        $xpath = new DOMXPath($doc);
        $attributes = static function (DOMElement $node) use ($ns, $xpath, $root): array {
            if ($node->namespaceURI !== $ns) {
                throw new InvalidArgumentException("Wrong namespace in $root");
            }
            foreach ($xpath->query('namespace::*', $node) as $binding) {
                if ($root !== 'svg' && $binding->nodeName !== 'xmlns:xml' && $binding->nodeValue !== $ns) {
                    throw new InvalidArgumentException("Unexpected namespace in $root");
                }
            }
            $attrs = [];
            foreach ($node->attributes as $attr) {
                if ($attr->namespaceURI !== null || str_contains($attr->name, ':')) {
                    throw new InvalidArgumentException("Unexpected qualified attribute in $root");
                }
                $attrs[$attr->name] = $attr->value;
            }
            ksort($attrs, SORT_STRING);
            return $attrs;
        };
        $top = $attributes($doc->documentElement);
        $rows = [];
        foreach ($doc->documentElement->childNodes as $child) {
            if ($child instanceof DOMText && preg_match($root === 'svg' ? '/^\s*$/uD' : '/^[ \t\n\r]*$/D', $child->data)) {
                continue;
            }
            if (!$child instanceof DOMElement || ($root !== 'svg' && $child->hasChildNodes())
                || ($root !== 'svg' && count($rows) >= 1024)) {
                throw new InvalidArgumentException("Unexpected content in $root");
            }
            foreach ($child->childNodes as $leaf) {
                if (!$leaf instanceof DOMText || !preg_match('/^\s*$/uD', $leaf->data)) {
                    throw new InvalidArgumentException("Invalid child element in $root");
                }
            }
            $rows[] = [$child->localName, $attributes($child)];
        }
        return [$top, $rows];
    }
}
