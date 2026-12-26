#!/usr/bin/env python3
"""Parses the files it is given with tree-sitter, for symbol-level test selection (spec-changes.ts).

stdin:  {"files": [{"key": ..., "path": ..., "text": ...}]}
stdout: {key: parsed file, or {"error": why}}
It reads no file, runs nothing and installs nothing. Exit 3: the tree-sitter packages are not there.

A parsed script: decls {name: {hash, uses, members, decorated}}, exports {name: {local} | {from, name}}, stars,
imports {local: {from, name}}, effects (side-effect imports), sources (every static import), strings (every other string).
The "#init" declaration is the top-level code outside declarations. A .svelte file is one unit: its hash and imports.
"""

import hashlib
import json
import re
import sys

try:
    import tree_sitter_javascript
    import tree_sitter_python
    import tree_sitter_typescript
    from tree_sitter import Language, Parser

    TS = Parser(Language(tree_sitter_typescript.language_typescript()))
    TSX = Parser(Language(tree_sitter_typescript.language_tsx()))
    JS = Parser(Language(tree_sitter_javascript.language()))
    PY = Parser(Language(tree_sitter_python.language()))
except (ImportError, TypeError) as e:
    print(e, file=sys.stderr)
    sys.exit(3)

INIT = "#init"
SCRIPT_BLOCK = re.compile(r"<script\b[^>]*>(.*?)</script\s*>", re.S | re.I)


class Unreadable(Exception):
    pass


def text(node):
    return node.text.decode("utf-8", "replace")


def sha(value):
    return hashlib.sha256(value.encode("utf-8", "replace")).hexdigest()[:16]


def shape(node, out):
    """The tree without comments and layout: what a declaration is, not how it is written."""
    if node.type == "comment":
        return
    if node.child_count == 0 or node.type in ("string", "template_string", "regex"):
        out.append(text(node))
        return
    out.append("(" + node.type)
    for child in node.children:
        shape(child, out)
    out.append(")")


def walk(node):
    stack = [node]
    while stack:
        n = stack.pop()
        yield n
        stack.extend(reversed(n.children))


NAMES = {"identifier", "type_identifier", "shorthand_property_identifier", "shorthand_property_identifier_pattern"}
MEMBER = {"member_expression": ("object", "property"), "attribute": ("object", "attribute")}
IMPORTS = {"import_statement", "import_from_statement", "future_import_statement"}


def string_value(node):
    return "".join(text(c) for c in node.children if c.type in ("string_fragment", "string_content"))


def is_source(node):
    """The string that names what a static import or re-export reads."""
    parent = node.parent
    return parent.type in ("import_statement", "export_statement") and parent.child_by_field_name("source") == node


def collect(node, decl):
    """What a subtree uses: identifiers, strings (a path may name a file) and `base.prop` pairs (namespace members)."""
    stack = [node]
    while stack:
        n = stack.pop()
        if n.type in IMPORTS:
            continue
        if n.type in MEMBER:
            obj, prop = (n.child_by_field_name(f) for f in MEMBER[n.type])
            if obj.type == "identifier" and prop is not None:
                decl["members"].add((text(obj), text(prop)))
            else:
                stack.append(obj)
            continue
        if n.type == "string" and not is_source(n):
            decl["strings"].add(string_value(n))
        if n.type in NAMES:
            decl["uses"].add(text(n))
        stack.extend(n.children)


class File:
    def __init__(self):
        self.decls = {}
        self.exports = {}
        self.stars = []
        self.imports = {}
        self.effects = []
        self.sources = []
        self.strings = []

    def declare(self, name, node, prefix="", decorated=False):
        d = self.decls.setdefault(name, {"shape": [], "uses": set(), "members": set(), "strings": set(), "decorated": False})
        d["shape"].append(prefix)
        shape(node, d["shape"])
        d["decorated"] = d["decorated"] or decorated
        collect(node, d)

    def result(self):
        decls = {
            name: {
                "hash": sha(" ".join(d["shape"])),
                "uses": sorted(d["uses"]),
                "members": sorted(d["members"]),
                "strings": sorted(d["strings"]),
                "decorated": d["decorated"],
            }
            for name, d in self.decls.items()
        }
        return {**vars(self), "decls": decls}


DECLARATIONS = {
    "function_declaration",
    "generator_function_declaration",
    "function_signature",
    "class_declaration",
    "abstract_class_declaration",
    "enum_declaration",
    "interface_declaration",
    "type_alias_declaration",
}
VARIABLES = {"lexical_declaration", "variable_declaration"}


def js_declaration(f, node, decorated):
    """Records a top-level declaration; the names it declares, or None when `node` is none."""
    if node.type in DECLARATIONS:
        name = node.child_by_field_name("name")
        name = text(name) if name else "default"
        f.declare(name, node, decorated=decorated or any(c.type == "decorator" for c in node.children))
        return [name]
    if node.type in VARIABLES:
        names = []
        kind = node.children[0].type
        for d in node.named_children:
            if d.type != "variable_declarator":
                continue
            pattern = d.child_by_field_name("name")
            found = [
                text(n)
                for n in walk(pattern)
                if n.type in ("identifier", "shorthand_property_identifier_pattern")
            ]
            for name in found:
                f.declare(name, d, prefix=kind)
            names += found
        return names
    return None


def js_import(f, node):
    source = node.child_by_field_name("source")
    if source is None:  # `import x = require()`: top-level code, and its string is followed as one
        f.declare(INIT, node)
        return
    if any(c.type == "type" for c in node.children):
        return
    spec = string_value(source)
    f.sources.append(spec)
    clause = next((c for c in node.named_children if c.type == "import_clause"), None)
    if clause is None:
        f.effects.append(spec)
        return
    for c in clause.named_children:
        if c.type == "identifier":
            f.imports[text(c)] = {"from": spec, "name": "default"}
        elif c.type == "namespace_import":
            f.imports[text(c.named_children[-1])] = {"from": spec, "name": "*"}
        elif c.type == "named_imports":
            for s in c.named_children:
                if s.type != "import_specifier" or any(x.type == "type" for x in s.children):
                    continue
                name = s.child_by_field_name("name")
                alias = s.child_by_field_name("alias") or name
                f.imports[text(alias)] = {"from": spec, "name": text(name).strip("'\"")}


def js_export(f, node):
    kinds = [c.type for c in node.children]
    if "type" in kinds:
        return
    source = node.child_by_field_name("source")
    spec = string_value(source) if source else None
    if spec is not None:
        f.sources.append(spec)
    clause = next((c for c in node.named_children if c.type == "export_clause"), None)
    namespace = next((c for c in node.named_children if c.type == "namespace_export"), None)
    declaration = node.child_by_field_name("declaration")
    value = node.child_by_field_name("value")
    if clause is not None:
        for s in clause.named_children:
            if s.type != "export_specifier" or any(x.type == "type" for x in s.children):
                continue
            name = s.child_by_field_name("name")
            alias = text(s.child_by_field_name("alias") or name).strip("'\"")
            local = text(name).strip("'\"")
            f.exports[alias] = {"from": spec, "name": local} if spec is not None else {"local": local}
    elif namespace is not None and spec is not None:
        f.exports[text(namespace.named_children[-1])] = {"from": spec, "name": "*"}
    elif spec is not None:
        f.stars.append(spec)
    elif declaration is not None:
        names = js_declaration(f, declaration, "decorator" in kinds)
        if names is None:
            f.declare(INIT, node)
            return
        for name in names:
            f.exports["default" if "default" in kinds else name] = {"local": name}
    elif value is not None:
        f.declare("default", value)
        f.exports["default"] = {"local": "default"}
    else:
        f.declare(INIT, node)


def javascript(f, root):
    for node in root.named_children:
        if node.type == "import_statement":
            js_import(f, node)
        elif node.type == "export_statement":
            js_export(f, node)
        elif node.type not in ("comment", "hash_bang_line") and js_declaration(f, node, False) is None:
            f.declare(INIT, node)
    for node in walk(root):
        if node.type == "string" and not is_source(node):
            f.strings.append(string_value(node))


def python_imports(f, node):
    if node.type == "import_statement":
        for n in node.children_by_field_name("name"):
            if n.type == "aliased_import":
                module = text(n.child_by_field_name("name"))
                f.imports[text(n.child_by_field_name("alias"))] = {"from": module, "name": "*"}
            else:
                module = text(n)
                # `import a.b` binds `a`: any use of it may reach `a.b`, so no member is followed
                f.imports[module.split(".")[0]] = {"from": module, "name": "*" if "." not in module else "**"}
            f.sources.append(module)
    elif node.type == "import_from_statement":
        module = text(node.child_by_field_name("module_name"))
        f.sources.append(module)
        if any(c.type == "wildcard_import" for c in node.named_children):
            f.stars.append(module)
        for n in node.children_by_field_name("name"):
            name = n.child_by_field_name("name") if n.type == "aliased_import" else n
            alias = n.child_by_field_name("alias") if n.type == "aliased_import" else n
            f.imports[text(alias)] = {"from": module, "name": text(name)}


def python(f, root):
    for node in root.named_children:
        definition = node.child_by_field_name("definition") or node  # only decorated_definition has the field
        first = node.named_children[0] if node.named_children else node
        left = None
        if node.type == "expression_statement" and first.type == "assignment":
            left = first.child_by_field_name("left")
        if definition.type in ("function_definition", "class_definition"):
            name = text(definition.child_by_field_name("name"))
            f.declare(name, node, decorated=node.type == "decorated_definition")
        elif left is not None:
            names = [text(n) for n in walk(left) if n.type == "identifier"]
            if left.type not in ("identifier", "pattern_list", "tuple_pattern"):
                f.declare(INIT, node)
                continue
            for name in names:
                f.declare(name, node)
        elif node.type in IMPORTS or node.type == "comment":
            continue
        elif not (node.type == "expression_statement" and first.type == "string"):
            f.declare(INIT, node)
    for node in walk(root):
        if node.type in IMPORTS:
            python_imports(f, node)
        elif node.type == "string":
            f.strings.append(string_value(node))
    for name in [*f.decls, *f.imports]:
        if name != INIT:
            f.exports[name] = {"local": name}


def tree(parser, source):
    root = parser.parse(source.encode("utf-8", "replace")).root_node
    if root.has_error:
        raise Unreadable("does not parse")
    return root


def parse(path, source):
    f = File()
    suffix = path.rsplit(".", 1)[-1].lower()
    if suffix == "svelte":
        for block in SCRIPT_BLOCK.findall(source):
            javascript(f, tree(TS, block))
        return {"unit": sha(source), **{k: v for k, v in f.result().items() if k != "decls"}}
    if suffix == "py":
        python(f, tree(PY, source))
    elif suffix in ("ts", "mts", "cts"):
        javascript(f, tree(TS, source))
    elif suffix == "tsx":
        javascript(f, tree(TSX, source))
    elif suffix in ("js", "jsx", "mjs", "cjs"):
        javascript(f, tree(JS, source))
    else:
        raise Unreadable("language not read")
    return f.result()


def main():
    out = {}
    for item in json.load(sys.stdin)["files"]:
        try:
            out[item["key"]] = parse(item["path"], item["text"])
        except (Unreadable, RecursionError) as e:
            out[item["key"]] = {"error": str(e)}
    json.dump(out, sys.stdout)


if __name__ == "__main__":
    main()
