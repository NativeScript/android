#include "jni.h"
#include "zip.h"
#include "NativeScriptAssert.h"
#include <dirent.h>
#include <libgen.h>
#include <utime.h>
#include <unistd.h>
#include <sys/stat.h>
#include <cerrno>
#include <cstdio>
#include <cstdlib>
#include <set>
#include <string>
#include <string_view>
#include "AssetExtractor.h"

using namespace tns;

namespace {

#if defined(__aarch64__)
constexpr char kAbi[] = "arm64-v8a";
#elif defined(__arm__)
constexpr char kAbi[] = "armeabi-v7a";
#elif defined(__x86_64__)
constexpr char kAbi[] = "x86_64";
#elif defined(__i386__)
constexpr char kAbi[] = "x86";
#endif

// The metadata of C libraries, in a folder per ABI.
constexpr std::string_view kNativeMetadata = "metadata/native/";

// `name` is relative to assets/.
bool IsForAnotherAbi(std::string_view name) {
    if (name.substr(0, kNativeMetadata.size()) != kNativeMetadata) {
        return false;
    }
    name.remove_prefix(kNativeMetadata.size());
    const std::string_view abi(kAbi);
    return name.substr(0, abi.size()) != abi || name.substr(abi.size(), 1) != "/";
}

void RemoveFilesExcept(const std::string& directory, const std::set<std::string>& names) {
    DIR* dir = opendir(directory.c_str());
    if (dir == nullptr) {
        return;
    }
    while (dirent* entry = readdir(dir)) {
        if (names.count(entry->d_name) == 0) {
            unlink((directory + entry->d_name).c_str());
        }
    }
    closedir(dir);
}

}  // namespace

std::string AssetExtractor::NativeMetadataDirectory(const std::string& filesPath) {
    return filesPath + "/" + std::string(kNativeMetadata) + kAbi + "/";
}

void AssetExtractor::ExtractAssets(JNIEnv* env, jobject obj, jstring apk, jstring input, jstring outputDir, jboolean _forceOverwrite) {
    auto forceOverwrite = JNI_TRUE == _forceOverwrite;
    auto strApk = jstringToString(env, apk);

    auto baseDir = jstringToString(env, outputDir);

    std::string filePrefix("assets/");
    int prefixLen = filePrefix.length();
    filePrefix.append(jstringToString(env, input));
    auto prfx = filePrefix.c_str();

    int err = 0;
    auto z = zip_open(strApk.c_str(), 0, &err);

    // Nothing downstream can run without the app's assets, and every call
    // below dereferences the archive.
    NS_CHECK(z != nullptr);
    zip_int64_t num = zip_get_num_entries(z, 0);
    struct zip_stat sb;
    struct zip_file* zf;
    char buf[65536];
    auto pathcopy = new char[1024];
    std::set<std::string> nativeMetadata;

    for (zip_int64_t i = 0; i < num; i++) {
        zip_stat_index(z, i, ZIP_STAT_MTIME, &sb);
        if (strstr(sb.name, prfx) == sb.name) {
            auto name = sb.name + prefixLen; // strlen("assets/") == 7
            if (IsForAnotherAbi(name)) {
                continue;
            }
            if (std::string_view(name).substr(0, kNativeMetadata.size()) == kNativeMetadata) {
                nativeMetadata.insert(strrchr(name, '/') + 1);
            }

            std::string assetFullname(baseDir);
            assetFullname.append(name);

            struct stat attrib;
            auto shouldOverwrite = true;
            int ret = stat(assetFullname.c_str(), &attrib);
            if (ret == 0 /* file exists */) {
                auto diff = difftime(sb.mtime, attrib.st_mtime);
                shouldOverwrite = diff > 0;
            }

            if (shouldOverwrite || forceOverwrite) {
                strcpy(pathcopy, name);
                auto path = dirname(pathcopy);
                std::string dirFullname(baseDir);
                dirFullname.append(path);
                mkdir_rec(dirFullname.c_str());

                zf = zip_fopen_index(z, i, 0);
                if (zf == nullptr) {
                    DEBUG_WRITE_FORCE(
                        "AssetExtractor: skipping '%s', it could not be opened "
                        "inside the apk (%s)",
                        sb.name, zip_strerror(z));
                    continue;
                }

                /*
                 * Extracted through a temporary and renamed once complete.
                 * Writing in place would truncate a good asset up front, and a
                 * read that fails partway would leave the remains behind: the
                 * mtime comparison above keeps whatever is already on disk
                 * unless the apk's copy is strictly newer, so a partial file
                 * would never be replaced on a later launch.
                 */
                std::string tempFullname(assetFullname);
                tempFullname.append(".ns-XXXXXX");

                // Exclusive creation, so two extractions of the same entry
                // cannot land on one temporary. mkstemp writes the name it
                // settled on back into the buffer.
                FILE* fd = nullptr;
                int tempFd = mkstemp(tempFullname.data());
                if (tempFd < 0) {
                    DEBUG_WRITE_FORCE(
                        "AssetExtractor: could not create a temporary for '%s' "
                        "(errno %d)",
                        assetFullname.c_str(), errno);
                } else {
                    fd = fdopen(tempFd, "w");
                    if (fd == nullptr) {
                        DEBUG_WRITE_FORCE(
                            "AssetExtractor: could not open the temporary for "
                            "'%s' (errno %d)",
                            assetFullname.c_str(), errno);
                        close(tempFd);
                        remove(tempFullname.c_str());
                    }
                }

                if (fd != nullptr) {
                    zip_int64_t sum = 0;
                    bool complete = true;
                    while (sum != (zip_int64_t)sb.size) {
                        zip_int64_t len = zip_fread(zf, buf, sizeof(buf));
                        // 0 means the entry ended early, -1 a read error. Both
                        // leave the loop unable to advance, and -1 would reach
                        // fwrite as a huge size_t.
                        if (len <= 0) {
                            DEBUG_WRITE_FORCE(
                                "AssetExtractor: '%s' ended after %lld of %llu "
                                "bytes (%s)",
                                sb.name, (long long)sum,
                                (unsigned long long)sb.size,
                                zip_file_strerror(zf));
                            complete = false;
                            break;
                        }

                        if (fwrite(buf, 1, len, fd) != (size_t)len) {
                            DEBUG_WRITE_FORCE(
                                "AssetExtractor: could not write '%s' (errno %d)",
                                assetFullname.c_str(), errno);
                            complete = false;
                            break;
                        }
                        sum += len;
                    }

                    complete = (fclose(fd) == 0) && complete;

                    if (complete && rename(tempFullname.c_str(),
                                           assetFullname.c_str()) == 0) {
                        utimbuf t;
                        t.modtime = sb.mtime;
                        utime(assetFullname.c_str(), &t);
                    } else {
                        remove(tempFullname.c_str());
                    }
                }

                zip_fclose(zf);
            }
        }
    }
    delete[] pathcopy;
    zip_close(z);

    if (filePrefix == "assets/metadata") {
        // The metadata of a library this version of the app no longer has would
        // still answer for it.
        RemoveFilesExcept(NativeMetadataDirectory(baseDir), nativeMetadata);
    }
}

void AssetExtractor::mkdir_rec(const char* dir) {
    char opath[256];
    snprintf(opath, sizeof(opath), "%s", dir);
    size_t len = strlen(opath);

    if (opath[len - 1] == '/') {
        opath[len - 1] = 0;
    }

    for (char* p = opath + 1; *p; p++) {
        if (*p == '/') {
            *p = 0;
            mkdir(opath, S_IRWXU);
            *p = '/';
        }
    }

    mkdir(opath, S_IRWXU);
}

std::string AssetExtractor::jstringToString(JNIEnv* env, jstring value) {
    if (value == nullptr) {
        return std::string();
    }

    jboolean f = false;
    const char* chars = env->GetStringUTFChars(value, &f);
    std::string s(chars);
    env->ReleaseStringUTFChars(value, chars);

    return s;
}
