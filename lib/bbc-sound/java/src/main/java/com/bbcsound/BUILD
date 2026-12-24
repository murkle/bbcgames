load(
    "@j2cl//build_defs:rules.bzl",
    "j2wasm_application",
    "j2wasm_library",
)

package(default_visibility = ["//visibility:public"])

j2wasm_library(
    name = "bbcsound_lib",
    srcs = glob(["*.java"]),
)

j2wasm_application(
    name = "bbcsound",
    entry_points = [
        "com.bbcsound.BbcSoundWasm#.*",
    ],
    deps = [":bbcsound_lib"],
)
